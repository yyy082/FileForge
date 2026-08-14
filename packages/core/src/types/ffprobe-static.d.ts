/**
 * ffprobe-static 是 CJS 包且未自带类型声明。
 * 它导出 `{ path, version }`;path 指向随包分发的 ffprobe 可执行文件。
 */
declare module 'ffprobe-static' {
  interface FfprobeStatic {
    path: string
    version: string
  }
  const ffprobe: FfprobeStatic
  export default ffprobe
}
