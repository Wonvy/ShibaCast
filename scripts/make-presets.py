# -*- coding: utf-8 -*-
"""生成内置的快捷键预设（presets/*.json）。

每个预设对应一个常用软件：录制或显示按键时，如果前台是这个软件，按下的快捷键旁边会显示它的中文功能名。
这里写的是各软件在 Windows 上的默认快捷键。改了下面的列表后重新运行：
    python3 scripts/make-presets.py
键名写法：修饰键用 Ctrl / Alt / Shift / Win；符号键用 BracketLeft（[）、BracketRight（]）、Slash（/）、
Backslash（\\）、Semicolon（;）、Equal（=）、Minus（-）、Comma（,）、Period（.）、Backquote（`）。
"""
import io, json, os

PRESETS = [
    ('system-default', '系统通用', None, None, [
        ('Ctrl+C', '复制'), ('Ctrl+V', '粘贴'), ('Ctrl+X', '剪切'), ('Ctrl+Z', '撤销'), ('Ctrl+Y', '重做'), ('Ctrl+A', '全选'),
        ('Ctrl+S', '保存'), ('Ctrl+F', '查找'), ('Ctrl+P', '打印'), ('Ctrl+N', '新建'), ('Ctrl+O', '打开'), ('Ctrl+W', '关闭'),
        ('Alt+Tab', '切换窗口'), ('Alt+F4', '关闭窗口'), ('Win+D', '显示桌面'), ('Win+E', '打开文件资源管理器'), ('Win+L', '锁定电脑'),
        ('Win+Shift+S', '截图'), ('Win+V', '剪贴板历史'), ('Win+Tab', '任务视图'), ('Ctrl+Shift+Escape', '任务管理器'),
        ('Win+ArrowLeft', '窗口靠左'), ('Win+ArrowRight', '窗口靠右'), ('Win+ArrowUp', '最大化窗口'), ('Win+ArrowDown', '还原 / 最小化窗口'),
        ('F2', '重命名'), ('F5', '刷新'), ('F11', '全屏'),
    ]),
    ('photoshop', 'Photoshop', 'Adobe Photoshop', 'Photoshop.exe', [
        ('V', '移动工具'), ('M', '矩形选框工具'), ('L', '套索工具'), ('W', '快速选择 / 魔棒工具'), ('C', '裁剪工具'), ('I', '吸管工具'),
        ('J', '修复画笔工具'), ('B', '画笔工具'), ('S', '仿制图章工具'), ('E', '橡皮擦工具'), ('G', '渐变 / 油漆桶工具'), ('P', '钢笔工具'),
        ('T', '文字工具'), ('U', '形状工具'), ('H', '抓手工具'), ('Z', '缩放工具'), ('X', '交换前景色和背景色'), ('D', '恢复默认前景色和背景色'),
        ('F', '切换屏幕模式'), ('Tab', '显示 / 隐藏面板'), ('BracketLeft', '缩小画笔'), ('BracketRight', '放大画笔'),
        ('Ctrl+Z', '撤销'), ('Ctrl+Shift+Z', '重做'), ('Ctrl+T', '自由变换'), ('Ctrl+J', '复制图层'), ('Ctrl+D', '取消选择'),
        ('Ctrl+Shift+I', '反选'), ('Ctrl+A', '全选'), ('Ctrl+G', '图层编组'), ('Ctrl+Shift+G', '取消图层编组'), ('Ctrl+E', '向下合并图层'),
        ('Ctrl+Shift+E', '合并可见图层'), ('Ctrl+Alt+Shift+E', '盖印可见图层'), ('Ctrl+Shift+N', '新建图层'),
        ('Ctrl+L', '色阶'), ('Ctrl+M', '曲线'), ('Ctrl+U', '色相 / 饱和度'), ('Ctrl+B', '色彩平衡'), ('Ctrl+I', '反相'),
        ('Ctrl+Shift+U', '去色'), ('Ctrl+Alt+I', '图像大小'), ('Ctrl+Alt+C', '画布大小'), ('Ctrl+0', '按屏幕大小缩放'), ('Ctrl+1', '100% 显示'),
        ('Ctrl+Equal', '放大'), ('Ctrl+Minus', '缩小'), ('Ctrl+R', '显示 / 隐藏标尺'), ('Ctrl+Semicolon', '显示 / 隐藏参考线'),
        ('Ctrl+BracketRight', '图层前移一层'), ('Ctrl+BracketLeft', '图层后移一层'), ('Ctrl+Alt+G', '创建剪贴蒙版'),
        ('Alt+Delete', '填充前景色'), ('Ctrl+Delete', '填充背景色'), ('Shift+F5', '填充'), ('Shift+F6', '羽化选区'),
        ('Ctrl+C', '复制'), ('Ctrl+V', '粘贴'), ('Ctrl+Shift+V', '原位粘贴'), ('Ctrl+N', '新建文档'), ('Ctrl+O', '打开'),
        ('Ctrl+S', '保存'), ('Ctrl+Shift+S', '另存为'), ('Ctrl+Alt+Shift+S', '存储为 Web 所用格式'), ('Ctrl+Alt+Shift+W', '导出为'),
    ]),
    ('illustrator', 'Illustrator', 'Adobe Illustrator', 'Illustrator.exe', [
        ('V', '选择工具'), ('A', '直接选择工具'), ('P', '钢笔工具'), ('T', '文字工具'), ('M', '矩形工具'), ('L', '椭圆工具'),
        ('B', '画笔工具'), ('N', '铅笔工具'), ('R', '旋转工具'), ('O', '镜像工具'), ('S', '比例缩放工具'), ('E', '自由变换工具'),
        ('G', '渐变工具'), ('I', '吸管工具'), ('K', '实时上色工具'), ('C', '剪刀工具'), ('H', '抓手工具'), ('Z', '缩放工具'),
        ('Shift+M', '形状生成器工具'), ('Shift+O', '画板工具'), ('Shift+E', '橡皮擦工具'), ('Shift+C', '锚点工具'),
        ('X', '切换填色和描边'), ('Shift+X', '互换填色和描边'), ('D', '默认填色和描边'), ('Slash', '无填色 / 无描边'),
        ('Ctrl+G', '编组'), ('Ctrl+Shift+G', '取消编组'), ('Ctrl+2', '锁定所选'), ('Ctrl+Alt+2', '全部解锁'), ('Ctrl+3', '隐藏所选'),
        ('Ctrl+Alt+3', '显示全部'), ('Ctrl+7', '建立剪切蒙版'), ('Ctrl+Alt+7', '释放剪切蒙版'), ('Ctrl+8', '建立复合路径'),
        ('Ctrl+J', '连接路径'), ('Ctrl+D', '再次变换'), ('Ctrl+Shift+O', '文字创建轮廓'),
        ('Ctrl+BracketRight', '前移一层'), ('Ctrl+BracketLeft', '后移一层'), ('Ctrl+Shift+BracketRight', '置于顶层'), ('Ctrl+Shift+BracketLeft', '置于底层'),
        ('Ctrl+Y', '轮廓 / 预览视图'), ('Ctrl+0', '画板适合窗口'), ('Ctrl+1', '实际大小'), ('Ctrl+R', '显示 / 隐藏标尺'), ('Ctrl+U', '智能参考线'),
        ('Ctrl+F', '贴在前面'), ('Ctrl+B', '贴在后面'), ('Ctrl+Shift+V', '就地粘贴'), ('Ctrl+Z', '撤销'), ('Ctrl+Shift+Z', '重做'),
        ('Ctrl+C', '复制'), ('Ctrl+V', '粘贴'), ('Ctrl+A', '全选'), ('Ctrl+Shift+A', '取消选择'), ('Ctrl+N', '新建文档'),
        ('Ctrl+S', '保存'), ('Ctrl+Shift+S', '另存为'), ('Ctrl+Alt+E', '导出为多种屏幕所用格式'), ('Ctrl+Shift+P', '置入'),
    ]),
    ('powerpoint', 'PowerPoint', 'Microsoft PowerPoint', 'POWERPNT.EXE', [
        ('Ctrl+M', '新建幻灯片'), ('Ctrl+D', '复制所选对象'), ('F5', '从头开始放映'), ('Shift+F5', '从当前幻灯片放映'), ('Escape', '结束放映'),
        ('Ctrl+G', '组合'), ('Ctrl+Shift+G', '取消组合'), ('Ctrl+Shift+C', '复制格式'), ('Ctrl+Shift+V', '粘贴格式'), ('Ctrl+Alt+V', '选择性粘贴'),
        ('Ctrl+E', '居中对齐'), ('Ctrl+L', '左对齐'), ('Ctrl+R', '右对齐'), ('Ctrl+J', '两端对齐'), ('Ctrl+B', '加粗'), ('Ctrl+I', '倾斜'),
        ('Ctrl+U', '下划线'), ('Ctrl+BracketRight', '增大字号'), ('Ctrl+BracketLeft', '减小字号'), ('Ctrl+K', '插入超链接'), ('Ctrl+T', '字体设置'),
        ('Alt+F9', '显示 / 隐藏参考线'), ('Shift+F9', '显示 / 隐藏网格线'), ('Alt+F10', '选择窗格'), ('F7', '拼写检查'),
        ('Ctrl+Z', '撤销'), ('Ctrl+Y', '重做'), ('Ctrl+C', '复制'), ('Ctrl+V', '粘贴'), ('Ctrl+X', '剪切'), ('Ctrl+A', '全选'),
        ('Ctrl+F', '查找'), ('Ctrl+H', '替换'), ('Ctrl+N', '新建演示文稿'), ('Ctrl+O', '打开'), ('Ctrl+S', '保存'), ('F12', '另存为'),
        ('Ctrl+P', '打印'), ('Ctrl+W', '关闭演示文稿'),
    ]),
    ('word', 'Word', 'Microsoft Word', 'WINWORD.EXE', [
        ('Ctrl+B', '加粗'), ('Ctrl+I', '倾斜'), ('Ctrl+U', '下划线'), ('Ctrl+E', '居中对齐'), ('Ctrl+L', '左对齐'), ('Ctrl+R', '右对齐'),
        ('Ctrl+J', '两端对齐'), ('Ctrl+1', '单倍行距'), ('Ctrl+2', '双倍行距'), ('Ctrl+5', '1.5 倍行距'),
        ('Ctrl+BracketRight', '增大字号'), ('Ctrl+BracketLeft', '减小字号'), ('Ctrl+Shift+C', '复制格式'), ('Ctrl+Shift+V', '粘贴格式'),
        ('Ctrl+Alt+1', '标题 1'), ('Ctrl+Alt+2', '标题 2'), ('Ctrl+Alt+3', '标题 3'), ('Ctrl+Shift+N', '正文样式'),
        ('Ctrl+K', '插入超链接'), ('Ctrl+Enter', '插入分页符'), ('Ctrl+Alt+F', '插入脚注'), ('Alt+Shift+D', '插入日期'),
        ('Shift+F3', '切换大小写'), ('F7', '拼写和语法检查'), ('Ctrl+D', '字体设置'), ('Ctrl+M', '增加缩进'), ('Ctrl+Shift+M', '减少缩进'),
        ('Ctrl+Z', '撤销'), ('Ctrl+Y', '重做'), ('Ctrl+C', '复制'), ('Ctrl+V', '粘贴'), ('Ctrl+X', '剪切'), ('Ctrl+A', '全选'),
        ('Ctrl+F', '查找'), ('Ctrl+H', '替换'), ('Ctrl+G', '定位'), ('Ctrl+N', '新建文档'), ('Ctrl+O', '打开'), ('Ctrl+S', '保存'),
        ('F12', '另存为'), ('Ctrl+P', '打印'), ('Ctrl+W', '关闭文档'),
    ]),
    ('excel', 'Excel', 'Microsoft Excel', 'EXCEL.EXE', [
        ('Ctrl+1', '设置单元格格式'), ('F2', '编辑单元格'), ('F4', '重复上一步 / 切换引用方式'), ('Alt+Enter', '单元格内换行'),
        ('Ctrl+Enter', '填充所选单元格'), ('Ctrl+D', '向下填充'), ('Ctrl+R', '向右填充'), ('Ctrl+E', '快速填充'),
        ('Ctrl+Semicolon', '输入当前日期'), ('Ctrl+Shift+Semicolon', '输入当前时间'), ('Alt+Equal', '自动求和'),
        ('Ctrl+Shift+L', '筛选'), ('Ctrl+T', '创建表格'), ('Ctrl+Shift+1', '数值格式'), ('Ctrl+Shift+4', '货币格式'), ('Ctrl+Shift+5', '百分比格式'),
        ('Ctrl+9', '隐藏行'), ('Ctrl+0', '隐藏列'), ('Ctrl+Space', '选中整列'), ('Shift+Space', '选中整行'),
        ('Shift+F11', '插入工作表'), ('F11', '创建图表工作表'),
        ('Alt+F1', '插入图表'), ('F9', '重新计算'), ('Ctrl+Backquote', '显示 / 隐藏公式'), ('Ctrl+Alt+V', '选择性粘贴'),
        ('Ctrl+B', '加粗'), ('Ctrl+I', '倾斜'), ('Ctrl+U', '下划线'),
        ('Ctrl+Z', '撤销'), ('Ctrl+Y', '重做'), ('Ctrl+C', '复制'), ('Ctrl+V', '粘贴'), ('Ctrl+X', '剪切'), ('Ctrl+A', '全选'),
        ('Ctrl+F', '查找'), ('Ctrl+H', '替换'), ('Ctrl+N', '新建工作簿'), ('Ctrl+O', '打开'), ('Ctrl+S', '保存'), ('F12', '另存为'), ('Ctrl+P', '打印'),
    ]),
    ('premiere', 'Premiere Pro', 'Adobe Premiere Pro', 'Adobe Premiere Pro.exe', [
        ('Space', '播放 / 停止'), ('J', '倒放'), ('K', '停止'), ('L', '播放 / 加速'), ('V', '选择工具'), ('C', '剃刀工具'),
        ('A', '向前选择轨道工具'), ('B', '波纹编辑工具'), ('N', '滚动编辑工具'), ('R', '比率拉伸工具'), ('Y', '外滑工具'), ('U', '内滑工具'),
        ('P', '钢笔工具'), ('H', '手形工具'), ('Z', '缩放工具'), ('T', '文字工具'), ('I', '标记入点'), ('O', '标记出点'), ('M', '添加标记'),
        ('S', '开关吸附'), ('F', '匹配帧'), ('Q', '波纹修剪上一个编辑点到播放头'), ('W', '波纹修剪下一个编辑点到播放头'),
        ('Ctrl+K', '在播放头处切开'), ('Ctrl+Shift+K', '切开所有轨道'), ('Shift+Delete', '波纹删除'), ('Ctrl+D', '应用视频过渡'),
        ('Ctrl+Shift+D', '应用音频过渡'), ('Ctrl+R', '速度 / 持续时间'), ('Ctrl+L', '链接 / 取消链接'), ('Ctrl+G', '编组'), ('Ctrl+Shift+G', '取消编组'),
        ('Ctrl+U', '制作子剪辑'), ('Enter', '渲染入点到出点的效果'), ('Backslash', '序列适合窗口'), ('Equal', '放大时间轴'), ('Minus', '缩小时间轴'),
        ('Ctrl+I', '导入'), ('Ctrl+M', '导出媒体'), ('Ctrl+N', '新建序列'), ('Ctrl+Z', '撤销'), ('Ctrl+Shift+Z', '重做'),
        ('Ctrl+C', '复制'), ('Ctrl+V', '粘贴'), ('Ctrl+Alt+V', '粘贴属性'), ('Ctrl+A', '全选'), ('Ctrl+S', '保存'), ('Ctrl+Shift+S', '另存为'),
    ]),
    ('after-effects', 'After Effects', 'Adobe After Effects', 'AfterFX.exe', [
        ('P', '位置'), ('S', '缩放'), ('R', '旋转'), ('T', '不透明度'), ('A', '锚点'), ('U', '显示有关键帧的属性'), ('E', '显示效果'), ('M', '显示蒙版'),
        ('V', '选取工具'), ('H', '手形工具'), ('Z', '缩放工具'), ('W', '旋转工具'), ('G', '钢笔工具'), ('Q', '形状工具'), ('Y', '锚点工具'),
        ('Space', '预览'), ('J', '上一个关键帧'), ('K', '下一个关键帧'), ('B', '工作区开头'), ('N', '工作区结尾'), ('F9', '缓动'),
        ('BracketLeft', '图层入点移到当前时间'), ('BracketRight', '图层出点移到当前时间'), ('Alt+BracketLeft', '修剪图层入点'), ('Alt+BracketRight', '修剪图层出点'),
        ('Ctrl+N', '新建合成'), ('Ctrl+K', '合成设置'), ('Ctrl+Y', '新建纯色图层'), ('Ctrl+Alt+Y', '新建调整图层'), ('Ctrl+Alt+Shift+Y', '新建空对象'),
        ('Ctrl+T', '文字工具'), ('Ctrl+Shift+C', '预合成'), ('Ctrl+D', '复制图层'), ('Ctrl+Shift+D', '拆分图层'), ('Ctrl+Alt+T', '时间重映射'),
        ('Alt+Shift+P', '添加位置关键帧'), ('Alt+Shift+S', '添加缩放关键帧'), ('Alt+Shift+R', '添加旋转关键帧'), ('Alt+Shift+T', '添加不透明度关键帧'),
        ('Ctrl+M', '添加到渲染队列'), ('Ctrl+Alt+M', '添加到 Media Encoder 队列'), ('Ctrl+I', '导入'), ('Ctrl+Z', '撤销'), ('Ctrl+Shift+Z', '重做'),
        ('Ctrl+C', '复制'), ('Ctrl+V', '粘贴'), ('Ctrl+A', '全选'), ('Ctrl+S', '保存'), ('Ctrl+Shift+S', '另存为'),
    ]),
    ('figma', 'Figma', 'Figma', 'Figma.exe', [
        ('V', '移动工具'), ('K', '缩放工具'), ('F', '画框工具'), ('R', '矩形'), ('O', '椭圆'), ('L', '直线'), ('Shift+L', '箭头'),
        ('P', '钢笔工具'), ('Shift+P', '铅笔工具'), ('T', '文字工具'), ('H', '抓手工具'), ('C', '评论'), ('I', '吸管'),
        ('Shift+A', '添加自动布局'), ('Ctrl+G', '编组'), ('Ctrl+Shift+G', '取消编组'), ('Ctrl+Alt+G', '用画框包住所选'), ('Ctrl+Alt+K', '创建组件'),
        ('Ctrl+Alt+B', '分离实例'), ('Ctrl+D', '复制所选'), ('Ctrl+BracketRight', '前移一层'), ('Ctrl+BracketLeft', '后移一层'),
        ('BracketRight', '置于顶层'), ('BracketLeft', '置于底层'), ('Ctrl+Shift+H', '显示 / 隐藏图层'), ('Ctrl+Shift+L', '锁定 / 解锁图层'),
        ('Ctrl+E', '拼合所选'), ('Ctrl+R', '重命名图层'), ('Shift+1', '缩放到适合画布'), ('Shift+2', '缩放到所选'), ('Ctrl+0', '缩放到 100%'),
        ('Ctrl+Backslash', '显示 / 隐藏界面'), ('Ctrl+Slash', '快速操作'), ('Shift+R', '显示 / 隐藏标尺'),
        ('Ctrl+Alt+C', '复制属性'), ('Ctrl+Alt+V', '粘贴属性'), ('Ctrl+Shift+K', '置入图片'), ('Ctrl+Shift+E', '导出'), ('Ctrl+Shift+O', '描边轮廓化'),
        ('Alt+A', '左对齐'), ('Alt+D', '右对齐'), ('Alt+W', '顶对齐'), ('Alt+S', '底对齐'), ('Alt+H', '水平居中'), ('Alt+V', '垂直居中'),
        ('Ctrl+Z', '撤销'), ('Ctrl+Shift+Z', '重做'), ('Ctrl+C', '复制'), ('Ctrl+V', '粘贴'), ('Ctrl+A', '全选'),
    ]),
    ('vscode', 'VS Code', 'Visual Studio Code', 'Code.exe', [
        ('Ctrl+P', '快速打开文件'), ('Ctrl+Shift+P', '命令面板'), ('Ctrl+B', '显示 / 隐藏侧边栏'), ('Ctrl+Backquote', '显示 / 隐藏终端'),
        ('Ctrl+Slash', '切换行注释'), ('Shift+Alt+A', '切换块注释'), ('Shift+Alt+F', '格式化文档'), ('F2', '重命名符号'),
        ('F12', '转到定义'), ('Alt+F12', '速览定义'), ('Shift+F12', '查找所有引用'), ('Ctrl+D', '选中下一个相同内容'), ('Ctrl+Shift+L', '选中所有相同内容'),
        ('Alt+ArrowUp', '向上移动行'), ('Alt+ArrowDown', '向下移动行'), ('Shift+Alt+ArrowUp', '向上复制行'), ('Shift+Alt+ArrowDown', '向下复制行'),
        ('Ctrl+Shift+K', '删除行'), ('Ctrl+Enter', '在下方插入行'), ('Ctrl+Shift+Enter', '在上方插入行'), ('Ctrl+G', '转到行'),
        ('Ctrl+Shift+O', '转到符号'), ('Ctrl+Space', '触发建议'), ('Ctrl+Period', '快速修复'), ('Ctrl+F', '查找'), ('Ctrl+H', '替换'),
        ('Ctrl+Shift+F', '在文件中查找'), ('Ctrl+Shift+E', '资源管理器'), ('Ctrl+Shift+G', '源代码管理'), ('Ctrl+Shift+X', '扩展'), ('Ctrl+Shift+D', '运行和调试'),
        ('F5', '开始调试'), ('Shift+F5', '停止调试'), ('F9', '切换断点'), ('F10', '单步跳过'), ('F11', '单步进入'),
        ('Ctrl+Backslash', '拆分编辑器'), ('Ctrl+W', '关闭编辑器'), ('Ctrl+Shift+T', '重新打开已关闭的编辑器'), ('Ctrl+Tab', '切换编辑器'),
        ('Ctrl+Z', '撤销'), ('Ctrl+Y', '重做'), ('Ctrl+S', '保存'), ('Ctrl+Shift+S', '另存为'), ('Ctrl+Comma', '打开设置'),
    ]),
    ('chrome', 'Chrome', 'Google Chrome', 'chrome.exe', [
        ('Ctrl+T', '新建标签页'), ('Ctrl+W', '关闭标签页'), ('Ctrl+Shift+T', '重新打开关闭的标签页'), ('Ctrl+N', '新建窗口'),
        ('Ctrl+Shift+N', '新建无痕窗口'), ('Ctrl+Tab', '下一个标签页'), ('Ctrl+Shift+Tab', '上一个标签页'), ('Ctrl+1', '第一个标签页'),
        ('Ctrl+9', '最后一个标签页'), ('Ctrl+L', '定位到地址栏'), ('Ctrl+R', '刷新'), ('F5', '刷新'), ('Ctrl+Shift+R', '强制刷新'),
        ('Alt+ArrowLeft', '后退'), ('Alt+ArrowRight', '前进'), ('Ctrl+F', '在页面中查找'), ('Ctrl+D', '添加书签'), ('Ctrl+Shift+B', '显示 / 隐藏书签栏'),
        ('Ctrl+H', '历史记录'), ('Ctrl+J', '下载内容'), ('F12', '开发者工具'), ('Ctrl+Shift+I', '开发者工具'), ('Ctrl+Shift+J', '控制台'),
        ('Ctrl+U', '查看网页源代码'), ('Ctrl+Equal', '放大页面'), ('Ctrl+Minus', '缩小页面'), ('Ctrl+0', '恢复默认缩放'), ('F11', '全屏'),
        ('Ctrl+P', '打印'), ('Ctrl+S', '保存网页'), ('Ctrl+Shift+Delete', '清除浏览数据'), ('Shift+Escape', '任务管理器'),
    ]),
]

out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'presets')
os.makedirs(out, exist_ok=True)
for preset_id, name, app_name, exe, mappings in PRESETS:
    seen = set()
    for keys, _ in mappings:
        assert keys not in seen, '%s 里 %s 重复了' % (preset_id, keys)
        seen.add(keys)
    data = {
        'preset_id': preset_id, 'name': name, 'app_name': app_name, 'exe_path': exe, 'platform': 'windows' if exe else None,
        'mappings': [{'keys': keys, 'label': label, 'action_id': None, 'tags': None} for keys, label in mappings],
    }
    with io.open(os.path.join(out, preset_id + '.json'), 'w', encoding='utf-8') as f:
        f.write(json.dumps(data, ensure_ascii=False, indent=2) + '\n')
    print('%-16s %3d 个快捷键' % (preset_id, len(mappings)))
