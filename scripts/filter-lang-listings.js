/* global hexo */
// True-bilingual support: the homepage and archives should list only the
// default-language (zh-CN) posts. English posts live in source/_posts/en/ with
// `lang: en` and are reached via the /en/ section, but as Hexo posts they would
// otherwise leak into the global index/archive listings.
//
// We re-register the `index` and `archive` generators (this overwrites the ones
// from hexo-generator-index / -archive) with thin wrappers that filter
// locals.posts down to non-English posts, then delegate to the originals. The
// core `post` generator is left untouched, so the English post PAGES are still
// generated; categories/tags are already language-separated because the English
// posts use English category/tag names.

const indexGenerator = require('hexo-generator-index/lib/generator');
const archiveGenerator = require('hexo-generator-archive/lib/generator');

const onlyDefaultLang = locals =>
  Object.assign({}, locals, {
    posts: locals.posts.filter(post => post.lang !== 'en')
  });

hexo.extend.generator.register('index', function (locals) {
  return indexGenerator.call(this, onlyDefaultLang(locals));
});

hexo.extend.generator.register('archive', function (locals) {
  return archiveGenerator.call(this, onlyDefaultLang(locals));
});
