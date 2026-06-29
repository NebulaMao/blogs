/* global hexo */
// Butterfly renders <html lang=config.language>; when `language` is a list
// (multilingual setup) it dumps the whole array. Rewrite the attribute to the
// page's real language based on the output path (/en/... => en, else zh-CN).
hexo.extend.filter.register('after_render:html', function (str, data) {
  const path = (data && data.path) || '';
  const lang = path === 'en/' || path.startsWith('en/') ? 'en' : 'zh-CN';
  return str.replace(/<html lang="[^"]*"/, '<html lang="' + lang + '"');
});
