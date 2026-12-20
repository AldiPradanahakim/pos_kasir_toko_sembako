/**
 * Penyesuaian viewport untuk keyboard virtual Android.
 *
 * - Memperbarui CSS var `--vv-height` dan `--vv-top` di <html> dari visualViewport.
 * - Memasang kelas `keyboard-terbuka` saat keyboard virtual tampak.
 * - Menggulir kolom yang difokuskan ke tengah layar (setelah 250ms & 450ms)
 *   supaya tidak tertutup keyboard, tanpa menggeser halaman ke samping.
 *
 * Idempoten: pemanggilan berulang tidak memasang listener ganda.
 */

let terpasang = false;

export function pasangKeyboard(): void {
  if (terpasang) return;
  terpasang = true;

  const root = document.documentElement;
  const vv = window.visualViewport;
  let timers: number[] = [];

  const sinkron = () => {
    const v = window.visualViewport;
    const tinggi = v ? Math.round(v.height) : window.innerHeight;
    const atas = v ? Math.round(v.offsetTop) : 0;
    root.style.setProperty('--vv-height', `${tinggi}px`);
    root.style.setProperty('--vv-top', `${atas}px`);
    const tinggiKeyboard = v ? window.innerHeight - v.height : 0;
    root.classList.toggle('keyboard-terbuka', tinggiKeyboard > 100);
  };

  const elemenEditabel = (target: EventTarget | null): target is HTMLElement => {
    if (!(target instanceof HTMLElement)) return false;
    if (target.isContentEditable) return true;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  };

  const atasTerlihat = () => {
    const v = window.visualViewport;
    return v ? v.offsetTop : 0;
  };
  const bawahTerlihat = () => {
    const v = window.visualViewport;
    return v ? v.offsetTop + v.height : window.innerHeight;
  };

  const gulirKeTampilan = (el: HTMLElement) => {
    if (!el.isConnected) return;
    if (document.activeElement !== el && !el.contains(document.activeElement)) return;

    // ScrollIntoView vertikal ke tengah; `inline: 'nearest'` mencegah lompatan horizontal.
    el.scrollIntoView({ block: 'center', inline: 'nearest' });

    // Pastikan kontainer gulir terdekat (modal/form) menampilkan kolom dalam area visual.
    let p: HTMLElement | null = el.parentElement;
    while (p && p !== document.body && p !== document.documentElement) {
      const gaya = window.getComputedStyle(p);
      const bisaGulirY = /(auto|scroll)/.test(gaya.overflowY) && p.scrollHeight > p.clientHeight + 2;
      if (bisaGulirY) {
        const er = el.getBoundingClientRect();
        const pr = p.getBoundingClientRect();
        const batasAtas = Math.max(pr.top, atasTerlihat()) + 12;
        const batasBawah = Math.min(pr.bottom, bawahTerlihat()) - 12;
        if (er.bottom > batasBawah) {
          p.scrollTop += er.bottom - batasBawah + 16;
        } else if (er.top < batasAtas) {
          p.scrollTop -= batasAtas - er.top + 16;
        }
        break;
      }
      p = p.parentElement;
    }

    // Jangan biarkan scrollIntoView menggeser dokumen ke samping.
    const v = window.visualViewport;
    if (!v && window.scrollX !== 0) {
      window.scrollTo(0, window.scrollY);
    }
  };

  const jadwalkanGulir = (el: HTMLElement) => {
    bersihkanTimer();
    for (const jeda of [250, 450]) {
      timers.push(window.setTimeout(() => gulirKeTampilan(el), jeda));
    }
  };

  const bersihkanTimer = () => {
    for (const t of timers) window.clearTimeout(t);
    timers = [];
  };

  const onFocusIn = (e: FocusEvent) => {
    if (!elemenEditabel(e.target)) return;
    sinkron();
    jadwalkanGulir(e.target);
  };

  const onFocusOut = () => {
    bersihkanTimer();
  };

  const onResize = () => {
    sinkron();
    const aktif = document.activeElement;
    if (elemenEditabel(aktif) && root.classList.contains('keyboard-terbuka')) {
      jadwalkanGulir(aktif);
    }
  };

  window.addEventListener('resize', sinkron);
  window.addEventListener('orientationchange', onResize);
  if (vv) {
    vv.addEventListener('resize', sinkron);
    vv.addEventListener('scroll', sinkron);
  }
  document.addEventListener('focusin', onFocusIn);
  document.addEventListener('focusout', onFocusOut);
  window.addEventListener('blur', bersihkanTimer);

  sinkron();
}
