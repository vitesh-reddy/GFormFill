/**
 * Ultra-compact core-only bookmarklet (< 4,850 chars total URI with profile).
 * Fits Chrome Android's hard 5,000-char Edit Bookmark URL limit AND Chrome Sync.
 * Keeps 18 core fields, D-026 draft protection, D-015 @iiits.in gate,
 * D-025 V68bde dropdowns, name split/join, phone cleanup, and custom aliases.
 */
export interface LitePayload {
  p: Record<string, string>;
  d?: string;
  e?: 1;
  c?: 0;
  a?: Array<[string, string]>;
}
declare global {
  interface Window { __gfLite?: (c: LitePayload) => void; }
}

window.__gfLite = async (c: LitePayload) => {
  const d = document, Q = (e: ParentNode, s: string) => e.querySelector<HTMLElement>(s);
  if (!Q(d, '#mG61Hd')) return;
  const p = c.p || {}, QA = (e: ParentNode, s: string) => [...e.querySelectorAll<HTMLElement>(s)];
  const G = (e: Element | null, a: string) => e?.getAttribute(a) || '';
  const N = (s: string) => s.replace(/<[^>]*>|&\w+;/g, ' ').toLowerCase().replace(/&/g, ' and ').replace(/\W+/g, ' ').replace(/\b(of|the|your|for|in|is|to|no)\b/g, '').replace(/\s+/g, ' ').trim();
  const W = (n: number) => new Promise((r) => setTimeout(r, n));
  const K = (e: HTMLElement) => { ['mousedown', 'mouseup'].map((t) => e.dispatchEvent(new MouseEvent(t, { bubbles: true }))); e.click(); };
  const T = 'true', A = 'aria-checked', V = 'data-value';
  const DV = (l: HTMLElement) => G(Q(l, '[jsname=d9BH4c] [aria-selected=true]'), V);
  const J = (s: string) => { try { return JSON.parse(s[0] === '%' ? '[' + s.slice(4) : s); } catch { return 0; } };
  const u = new Set<string>(), dr = new Set<string>();
  let ok = 0;
  for (const e of J(G(Q(d, '#mG61Hd'), 'data-draft-response'))?.[6] || []) e?.[2]?.[0] && dr.add('' + e[6]);
  for (const h of QA(d, '[name^="entry."]') as HTMLInputElement[]) h.value && dr.add(h.name.split('.')[1]);
  const ec = Q(d, '[jsname=MPu53c]');
  if (ec && c.c !== 0 && (G(Q(d, '[data-user-email-address]'), 'data-user-email-address') || Q(d, '.EbMsme')?.textContent || '').toLowerCase().includes('@' + (c.d || 'iiits.in')) && G(ec, A) !== T) { K(ec); await W(20); G(ec, A) === T && ok++; }

  const F = 'father|mother|parent', P = 'post|pg|10th|12th|tenth|twelfth', C = 'college|instit|official|univ|iiit', Z = `sur|full|${F}`;
  const RL = `fi~first~mid|last|${Z}~1;mi~middle~first|last|${Z}~1;la~last|surname~first|mid|full|${F}~1;fn~full name|student name|^name$~first|mid|last|sur|${F}|${C}|school|company|hostel~1;ce~(${C}).*mail|mail.*(${C})~personal|gmail|alt|${F}~1;pe~(personal|alt).*mail|gmail~${C}|${F}~1;de~e?mail~${C}|personal|gmail|${F}|company~1;ap~(alt|second).*(phone|mob|contact|num)~${F}|mail|room|roll~1;ph~phone|mob|contact|whatsapp~alt|second|${F}|mail|room|roll~1;rn~roll|student id|reg\\w* num~room|phone|utr|trans|pan|aadh|mail~1;ge~gender|sex~~;co~course|degree|program\\b~${P}|branch|stream|fee|cgpa|year|college~;br~branch|disc|stream|dep|major~${P}|bank~;gy~(pass|grad)\\w*.*year|year.*(pass|grad)~${P}|birth|dob|join~;yr~(current|acad|study|ug) year|^year$~pass|grad|birth|dob|join|${P}~;cn~${C}~mail|id|roll|school|${P}|company|hostel|cgpa~1;rm~room~mate~1;ho~hostel~room|fee|pay~`
    .split(';').map((r) => { const [k, a, b, f] = r.split('~'); return [k, new RegExp(`\\b(${a})`), b ? new RegExp(`\\b(${b})`) : 0, f] as const; });
  const SY: Record<string, string[]> = {
    co: ['b tech|btech|be|ug', 'm tech|mtech|me|pg'],
    br: ['cse|computer science|cs', 'ece|electronics', 'ai and ds|aids|ai ds'],
    yr: ['1|1st|first|ug1', '2|2nd|second|ug2', '3|3rd|third|ug3', '4|4th|fourth|final|ug4'],
    ge: ['male|m', 'female|f'],
  };

  for (const it of QA(d, '[role=listitem]')) {
    const pe = Q(it, '[data-params]'), m = pe && J(G(pe, 'data-params'))?.[0], fe = m?.[4]?.[0];
    const ti: string = m ? m[1] || '' : Q(it, '[type=email]') ? 'Email' : '', t: number = m ? m[3] : ti ? 0 : -1;
    if (!ti || ![0, 2, 3, 4].includes(t) || dr.has('' + fe?.[0])) continue;
    const ch = t > 1, ct = ch ? (t === 3 ? Q(it, '[role=listbox]') : it) : Q(it, 'input');
    if (!ct) continue;
    const ip = ct as HTMLInputElement;
    if (!ch ? (ip.value || G(ip, 'data-initial-value')) : (t === 3 ? DV(ct) : Q(it, `[${A}=true]`))) continue;
    const fn = N(ti), cn = N(ti.replace(/\([^)]*\)/g, ' ')) || fn, sg = [cn, ...ti.split(/\/|\|/).map((x) => N(x.replace(/\([^)]*\)/g, ' ')))];
    const k = (c.a || []).find(([a]) => a === fn || a === cn)?.[1] || (/^first (and )?last name$/.test(fn) && !u.has('fn') ? 'fn' : '') || RL.find(([rk, ps, ng, f]) => !u.has(rk) && !(f && ch) && !(ng && ng.test(cn)) && sg.some((s) => ps.test(s)))?.[0];
    if (!k) continue;
    const f = (p.fn || '').split(/\s+/), kk = k === 'de' ? (c.e ? 'pe' : 'ce') : k;
    let v = p[kk] || (kk === 'fn' ? [p.fi, p.mi, p.la].filter(Boolean).join(' ') || p.sh : kk === 'fi' ? f[0] : kk === 'la' && f[1] ? f.at(-1) : '') || '';
    if (!v) continue;
    const tx = (ti + (m?.[2] || '')).toLowerCase();
    if ((k === 'ph' || k === 'ap') && (fe?.[4]?.[0]?.[0] === 1 || /10/.test(tx))) v = v.replace(/\D/g, '').slice(-10);
    if (ch) {
      const op: string[] = (fe?.[1] || []).map((o: string[]) => o[0] || ''), n = N(v);
      const gs = SY[k]?.find((s) => s.split('|').includes(n))?.split('|');
      const mv = op.find((x) => N(x) === n) || (gs && op.find((x) => gs.some((z) => N(x) === z || (z.length > 3 && N(x).includes(z)))));
      if (!mv) continue;
      const mn = N(mv);
      if (t === 3) {
        const pp = Q(ct, '[jsname=V68bde]');
        K(Q(ct, '[jsname=LgbsSe]') || ct);
        let o: HTMLElement | undefined;
        for (let i = 0; i < 20 && !(await W(25), pp?.style.display !== 'none' && (o = QA(pp || ct, '[data-value]').find((z) => N(G(z, V)) === mn))); i++);
        if (o) { K(o); for (let i = 0; i < 12; i++) if (await W(25), N(DV(ct)) === mn) { u.add(k); ok++; break; } }
      } else {
        const nd = QA(it, `[role=${t === 2 ? 'radio' : 'checkbox'}]`).find((e) => N(G(e, 'data-answer-value') || G(e, V) || e.closest('label')?.textContent || '') === mn);
        if (nd) { K(nd); await W(20); if (G(nd, A) !== T) { const lb = nd.closest('label'); lb && (K(lb), await W(20)); } if (G(nd, A) === T) { u.add(k); ok++; } }
      }
    } else {
      if (k === 'yr' && /^[1-4]$/.test(v)) v += ['', 'st', 'nd', 'rd', 'th'][+v] + ' year';
      if (/block|capital/.test(tx)) v = v.toUpperCase();
      ip.value = v;
      ['input', 'change'].map((n) => ip.dispatchEvent(new Event(n, { bubbles: true })));
      u.add(k); ok++;
    }
  }
  const el = d.body.appendChild(Object.assign(d.createElement('div'), { textContent: ok ? `Filled ${ok}` : 'Empty' }));
  el.style.cssText = 'position:fixed;right:8px;bottom:8px;z-index:999;background:#1b6b44;color:#fff;padding:6px';
  setTimeout(() => el.remove(), 2e3);
};
