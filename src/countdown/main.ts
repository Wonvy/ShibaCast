// 开始录制前屏幕中央的倒计时数字。主窗口隐藏、用快捷键开始录制时，这是唯一能看到的提示。
import { listen } from '@tauri-apps/api/event'
import { installErrorLogging } from '../shared/diagnostics'

installErrorLogging()

const element = document.getElementById('count') as HTMLElement
const show = (seconds: number) => {
  if (!(seconds > 0)) return
  element.textContent = String(seconds)
  // 重新触发动画
  element.classList.remove('tick')
  void element.offsetWidth
  element.classList.add('tick')
}

// 窗口第一次创建时，数字通过地址传进来；之后每秒由后端发事件更新。
show(Number(new URLSearchParams(location.search).get('n')))
void listen<number>('countdown-tick', event => show(event.payload))
