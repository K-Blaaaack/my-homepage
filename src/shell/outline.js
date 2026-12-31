// Keep heading focus, section highlights and reading progress in sync.
export function bindOutline(doc, win) {
  let frame = 0;
  function update() {
    frame = 0;
    const main = doc.querySelector('#rdMain');
    const reading = main?.getClientRects().length;
    const links = doc.querySelectorAll(reading ? '#rdSide .toc-l' : '#homeView:not([hidden]) .contents a');
    const sections = reading ? main.querySelectorAll('h2, h3') : null;
    const threshold = reading && sections.length
      ? parseFloat(win.getComputedStyle(sections[0]).scrollMarginTop) + 4 : 112;
    let current;
    links.forEach((link, i) => {
      const section = reading ? sections[i] : doc.getElementById(link.hash.slice(1));
      if (section && section.getBoundingClientRect().top <= threshold) current = link;
    });
    if (win.scrollY + win.innerHeight >= doc.documentElement.scrollHeight - 2) current = links[links.length - 1];
    for (const link of links) {
      if (link === current) {
        if (!link.hasAttribute('aria-current')) link.setAttribute('aria-current', 'location');
      } else if (link.hasAttribute('aria-current')) link.removeAttribute('aria-current');
    }
    if (reading) {
      const distance = main.getBoundingClientRect().bottom + win.scrollY - win.innerHeight;
      const percent = distance <= 0 ? 100 : Math.min(100, Math.round(win.scrollY / distance * 100));
      const label = doc.getElementById('rdPercent');
      if (label.textContent !== percent + '%') {
        label.textContent = percent + '%';
        doc.getElementById('rdProgress').style.width = percent + '%';
      }
    }
  }
  function schedule() {
    if (!frame) frame = win.requestAnimationFrame(update);
  }
  win.addEventListener('scroll', schedule, { passive:true });
  win.addEventListener('resize', schedule);
  doc.addEventListener('load', e => { if (e.target.closest?.('#rdMain')) schedule(); }, true);
  return schedule;
}
