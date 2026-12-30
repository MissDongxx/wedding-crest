// Shared by the site and private Monitor RPC. Only enumerated labels reach storage.
const pageReasons = {
  nullLength: 'TypeError：读取空值的 length 属性',
  nullRead: 'TypeError：读取 null 的属性',
  undefinedRead: 'TypeError：读取 undefined 的属性',
  undefinedVariable: 'ReferenceError：变量未定义',
  notFunction: 'TypeError：调用了非函数的值',
  chunk: '动态 JS 模块加载失败（ChunkLoadError）',
  network: '网络请求失败（未取得响应）',
  hydration: 'React 首屏服务端与客户端渲染不一致',
  quota: '浏览器存储空间不足',
  stackOverflow: '调用栈溢出',
  json: 'JSON 解析失败',
  opaque: '跨域脚本异常，浏览器隐藏了明细',
  reference: 'ReferenceError：引用异常',
  type: 'TypeError：类型异常',
  syntax: 'SyntaxError：语法异常',
  other: '未分类异常（原文未采集）',
  image: '图片加载失败',
  script: '脚本加载失败',
  link: '样式或链接资源加载失败',
  video: '视频加载失败',
  audio: '音频加载失败',
};
const pageRoutes = new Set([
  '/',
  '/create',
  '/pricing',
  '/design',
  '/wedding-crest',
  '/human-design',
  '/my-designs',
  '/wedding-crest-examples',
  '/wedding-crest-generator',
  '/wedding-monogram-maker',
  '/wedding-logo-maker',
  '/wedding-welcome-sign-maker',
  '/table-number-maker',
  '/blog',
  '/contact',
  '/privacy-policy',
  '/terms-of-service',
  '/acceptable-use',
]);
function validPageSample(x) {
  const validNumber = (n) => Number.isInteger(n) && n >= 0 && n <= 10000000;
  return (
    x &&
    typeof x === 'object' &&
    Object.keys(x).length === 7 &&
    pageRoutes.has(x.page) &&
    ['js', 'promise', 'resource'].includes(x.kind) &&
    typeof x.code === 'string' &&
    Object.hasOwn(pageReasons, x.code) &&
    (x.kind === 'resource') ===
      ['image', 'script', 'link', 'video', 'audio'].includes(x.code) &&
    typeof x.source === 'string' &&
    /^(?:unknown|external|sameSite|inline|(?:[0-9]{1,6}|page|layout|webpack|main-app|framework|main)-[a-f0-9]{8,20}\.js)$/.test(
      x.source
    ) &&
    validNumber(x.line) &&
    validNumber(x.column) &&
    typeof x.automation === 'boolean'
  );
}
function pagePlatform(ua) {
  const browser = /Edg\//i.test(ua)
    ? 'Edge'
    : /Firefox|FxiOS/i.test(ua)
      ? 'Firefox'
      : /Chrome|CriOS/i.test(ua)
        ? 'Chrome'
        : /Safari/i.test(ua)
          ? 'Safari'
          : '未知浏览器';
  const os = /Android/i.test(ua)
    ? 'Android'
    : /iPhone|iPad|iPod/i.test(ua)
      ? 'iOS'
      : /Windows/i.test(ua)
        ? 'Windows'
        : /Macintosh|Mac OS/i.test(ua)
          ? 'macOS'
          : /Linux/i.test(ua)
            ? 'Linux'
            : '未知系统';
  const device = /iPad|Tablet/i.test(ua)
    ? '平板'
    : /Mobile|Android|iPhone/i.test(ua)
      ? '移动端'
      : '桌面端';
  return {
    browser,
    os,
    device,
    bot: /Headless|bot\b|crawler|spider|Lighthouse|Playwright/i.test(ua),
  };
}
export { validPageSample, pagePlatform };
