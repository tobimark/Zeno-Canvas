const search = document.querySelector('input[type=search]');
const status = document.querySelector('[role=status]');
const topics = [...document.querySelectorAll('nav a')].map(link => ({
  link,
  section: document.querySelector(link.hash),
}));
const groups = document.querySelectorAll('nav > div');
const header = document.querySelector('header');

function filterTopics() {
  const words = search.value.toLowerCase().trim().split(/\s+/);
  let count = 0;
  for (const {link, section} of topics) {
    const text = section.textContent.toLowerCase();
    link.hidden = !words.every(word => text.includes(word));
    if (!link.hidden) count++;
  }
  for (const group of groups) group.hidden = !group.querySelector('a:not([hidden])');
  status.textContent = !count ? '没有匹配的章节，请换个关键词。'
    : search.value.trim() ? '找到 ' + count + ' 个章节' : '';
}

function trackSection() {
  const edge = header.offsetHeight + 20;
  let current = topics[0];
  for (const topic of topics) {
    if (topic.section.getBoundingClientRect().top <= edge) current = topic;
  }
  if (innerHeight + scrollY >= document.documentElement.scrollHeight - 2) current = topics.at(-1);
  if (current.link.hasAttribute('aria-current')) return;
  for (const {link} of topics) link.removeAttribute('aria-current');
  current.link.setAttribute('aria-current', 'location');
}

search.addEventListener('input', filterTopics);
search.addEventListener('keydown', event => {
  if (event.isComposing) return;
  if (event.key === 'Enter') document.querySelector('nav a:not([hidden])')?.click();
  if (event.key === 'Escape') {
    search.value = '';
    filterTopics();
    search.blur();
  }
});
document.addEventListener('keydown', event => {
  if (event.key === '/' && event.target !== search && !event.ctrlKey && !event.metaKey && !event.altKey) {
    event.preventDefault();
    search.focus();
  }
});
document.querySelector('nav').addEventListener('click', event => {
  if (!event.target.closest('a')) return;
  search.value = '';
  search.blur();
  filterTopics();
});
window.addEventListener('scroll', trackSection, {passive:true});
window.addEventListener('resize', trackSection);
window.addEventListener('load', trackSection);
trackSection();
