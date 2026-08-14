/**
 * ffmpeg-static 的 CJS 运行时导出是二进制路径字符串(或 null),
 * 但其自带类型在 NodeNext 解析下会把默认导入当成模块命名空间。
 * 这里用 ambient 声明覆盖,与实际运行时保持一致。
 */
declare module 'ffmpeg-static' {
  const pathToFfmpeg: string | null
  export default pathToFfmpeg
}
