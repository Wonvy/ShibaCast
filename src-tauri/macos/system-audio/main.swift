// ShibaCast 的 macOS 系统声音采集助手。
//
// 用 ScreenCaptureKit 采集“电脑正在播放的声音”，写成 48 kHz / 16 位 / 双声道的 WAV。
// 主程序把它当作子进程启动：
//   shibacast-system-audio <输出.wav>   开始采集；向标准输入写入 q（或关闭标准输入）后收尾退出
//   shibacast-system-audio --check       只检查当前系统能否使用，可用时退出码为 0
// 第一段音频到达时，在标准错误输出一行 “Duration: N/A, start: <秒>”，其中的时间是系统主机时钟，
// 主程序用它把音轨和画面对齐（格式与 FFmpeg 的输入信息行相同，便于共用解析）。
// 需要 macOS 13 或更高版本，以及“屏幕录制”权限（权限算在启动它的应用头上）。

import CoreMedia
import Foundation
import ScreenCaptureKit

let sampleRate = 48_000
let channelCount = 2

func log(_ message: String) {
    FileHandle.standardError.write((message + "\n").data(using: .utf8)!)
}

@available(macOS 13.0, *)
final class Recorder: NSObject, SCStreamOutput, SCStreamDelegate, @unchecked Sendable {
    private let file: FileHandle
    private let queue = DispatchQueue(label: "shibacast.system-audio.writer")
    private var dataBytes: UInt64 = 0
    private var announced = false
    private var finished = false
    var stream: SCStream?

    init?(path: String) {
        guard FileManager.default.createFile(atPath: path, contents: nil), let handle = FileHandle(forWritingAtPath: path) else { return nil }
        file = handle
        super.init()
        file.write(header(dataBytes: 0))
    }

    var sampleQueue: DispatchQueue { queue }

    private func header(dataBytes: UInt32) -> Data {
        var data = Data()
        func append<T: FixedWidthInteger>(_ value: T) { withUnsafeBytes(of: value.littleEndian) { data.append(contentsOf: $0) } }
        let blockAlign = UInt16(channelCount * 2)
        data.append("RIFF".data(using: .ascii)!); append(UInt32(36) &+ dataBytes)
        data.append("WAVE".data(using: .ascii)!); data.append("fmt ".data(using: .ascii)!)
        append(UInt32(16)); append(UInt16(1)); append(UInt16(channelCount)); append(UInt32(sampleRate))
        append(UInt32(sampleRate) * UInt32(blockAlign)); append(blockAlign); append(UInt16(16))
        data.append("data".data(using: .ascii)!); append(dataBytes)
        return data
    }

    func stream(_ stream: SCStream, didOutputSampleBuffer sampleBuffer: CMSampleBuffer, of type: SCStreamOutputType) {
        guard type == .audio, !finished, sampleBuffer.isValid, sampleBuffer.numSamples > 0 else { return }
        if !announced {
            announced = true
            log("Duration: N/A, start: \(String(format: "%.6f", CMTimeGetSeconds(sampleBuffer.presentationTimeStamp))), bitrate: N/A")
        }
        let frames = sampleBuffer.numSamples
        var pcm = Data(count: frames * channelCount * 2)
        do {
            try sampleBuffer.withAudioBufferList { list, _ in
                // ScreenCaptureKit 给的是 32 位浮点：通常每个声道一个缓冲区，个别情况下是交错的单个缓冲区。
                let buffers = Array(list)
                guard let first = buffers.first, first.mData != nil else { return }
                let interleaved = buffers.count == 1 && Int(first.mNumberChannels) > 1
                let sourceChannels = interleaved ? Int(first.mNumberChannels) : buffers.count
                pcm.withUnsafeMutableBytes { raw in
                    let out = raw.bindMemory(to: Int16.self)
                    for channel in 0..<channelCount {
                        let source = min(channel, sourceChannels - 1)
                        let buffer = interleaved ? first : buffers[source]
                        guard let samples = buffer.mData?.assumingMemoryBound(to: Float32.self) else { continue }
                        let available = Int(buffer.mDataByteSize) / MemoryLayout<Float32>.size
                        for frame in 0..<frames {
                            let index = interleaved ? frame * sourceChannels + source : frame
                            let value = index < available ? samples[index] : 0
                            out[frame * channelCount + channel] = Int16(max(-1, min(1, value)) * 32767).littleEndian
                        }
                    }
                }
            }
        } catch { return }
        // WAV 的长度字段是 32 位：接近 4 GB 时停止写入（约 6 小时）
        guard dataBytes + UInt64(pcm.count) < 0xFFFF_FF00 else { return }
        file.write(pcm)
        dataBytes += UInt64(pcm.count)
    }

    func stream(_ stream: SCStream, didStopWithError error: Error) {
        log("error: \(error.localizedDescription)")
        queue.async { self.finish(); exit(1) }
    }

    /// 回填 WAV 头里的长度并关闭文件。只在写入队列上调用。
    func finish() {
        guard !finished else { return }
        finished = true
        file.seek(toFileOffset: 0)
        file.write(header(dataBytes: UInt32(truncatingIfNeeded: dataBytes)))
        try? file.close()
    }
}

guard #available(macOS 13.0, *) else {
    log("error: system audio capture requires macOS 13 or later")
    exit(3)
}
let arguments = CommandLine.arguments
if arguments.count == 2, arguments[1] == "--check" { print("ok"); exit(0) }
guard arguments.count == 2, let recorder = Recorder(path: arguments[1]) else {
    log("usage: shibacast-system-audio <output.wav> | --check")
    exit(64)
}

func stop() {
    Task {
        try? await recorder.stream?.stopCapture()
        recorder.sampleQueue.sync { recorder.finish() }
        exit(0)
    }
}

Task {
    do {
        let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
        guard let display = content.displays.first else { log("error: no display found"); exit(2) }
        let configuration = SCStreamConfiguration()
        configuration.capturesAudio = true
        configuration.sampleRate = sampleRate
        configuration.channelCount = channelCount
        configuration.excludesCurrentProcessAudio = false
        // 只要声音：画面设成最小尺寸、最低帧率，尽量不占资源
        configuration.width = 2
        configuration.height = 2
        configuration.minimumFrameInterval = CMTime(value: 1, timescale: 1)
        let stream = SCStream(filter: SCContentFilter(display: display, excludingWindows: []), configuration: configuration, delegate: recorder)
        try stream.addStreamOutput(recorder, type: .audio, sampleHandlerQueue: recorder.sampleQueue)
        recorder.stream = stream
        try await stream.startCapture()
        log("ready")
    } catch {
        log("error: \(error.localizedDescription)")
        exit(2)
    }
}

// 主程序通过标准输入通知结束：收到 q，或者主程序退出导致标准输入关闭
DispatchQueue.global().async {
    while let line = readLine() { if line.hasPrefix("q") { break } }
    stop()
}
signal(SIGTERM, SIG_IGN)
let terminate = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .main)
terminate.setEventHandler { stop() }
terminate.resume()
dispatchMain()
