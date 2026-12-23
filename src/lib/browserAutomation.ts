export interface BrowserAutomationPlan {
  kind: 'navigate' | 'extract' | 'fill_form' | 'contextual_reply' | 'ecommerce' | 'read_aloud' | 'interact';
  url?: string;
  dontSend: boolean;
  summary: string;
  script: string;
}

export function parseHinglishBrowserCommand(raw: string): BrowserAutomationPlan {
  const text = raw.trim();
  const lower = text.toLowerCase();
  const dontSend =
    lower.includes("don't send") ||
    lower.includes('dont send') ||
    lower.includes('bhejna mat') ||
    lower.includes('mat bhejo') ||
    lower.includes('type only') ||
    lower.includes('sirf type');

  // 1. Navigation ("youtube kholo", "amazon.in par jao", "search ...")
  if (
    lower.includes('kholo') ||
    lower.includes('open ') ||
    lower.includes('par jao') ||
    lower.includes('navigate ')
  ) {
    const urlMatch = text.match(/https?:\/\/\S+|[a-zA-Z0-9-]+\.(com|in|org|io|net|ai|dev)\S*/i);
    let targetUrl = urlMatch ? urlMatch[0] : '';
    if (!targetUrl) {
      if (lower.includes('youtube')) targetUrl = 'https://www.youtube.com';
      else if (lower.includes('gmail')) targetUrl = 'https://mail.google.com';
      else if (lower.includes('linkedin')) targetUrl = 'https://www.linkedin.com';
      else if (lower.includes('amazon')) targetUrl = 'https://www.amazon.in';
      else if (lower.includes('flipkart')) targetUrl = 'https://www.flipkart.com';
      else targetUrl = `https://duckduckgo.com/?q=${encodeURIComponent(text.replace(/kholo|open|par jao|navigate/gi, '').trim())}`;
    }
    if (!/^https?:\/\//i.test(targetUrl)) targetUrl = `https://${targetUrl}`;
    return {
      kind: 'navigate',
      url: targetUrl,
      dontSend,
      summary: `Navigating to ${targetUrl}`,
      script: 'document.title',
    };
  }

  // 2. Information Extraction
  if (lower.includes('extract') || lower.includes('nikalo') || lower.includes('summarize') || lower.includes('padho') || lower.includes('read')) {
    const isRead = lower.includes('padho') || lower.includes('read') || lower.includes('speak') || lower.includes('bolo');
    return {
      kind: isRead ? 'read_aloud' : 'extract',
      dontSend,
      summary: isRead ? 'Extracting page text to read aloud' : 'Extracting headings, prices & key info',
      script: `(() => {
        const title = document.title;
        const h = Array.from(document.querySelectorAll('h1,h2')).slice(0,5).map(e => e.innerText.trim()).filter(Boolean);
        const prices = Array.from(document.body.innerText.matchAll(/(?:₹|Rs\\.?|\\$)\\s?[0-9,]+(?:\\.[0-9]{1,2})?/g)).slice(0,6).map(m => m[0]);
        const body = (document.body.innerText || '').replace(/\\s+/g,' ').trim().slice(0, 700);
        return JSON.stringify({ title, headings: h, prices, excerpt: body });
      })()`,
    };
  }

  // 3. Complex Form Filling (name, email, phone patterns)
  if (lower.includes('form') || lower.includes('bharo') || lower.includes('fill ')) {
    const emailMatch = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-z]{2,}/i);
    const phoneMatch = text.match(/(?:\+91[\s-]?)?[6-9]\d{9}|\b\d{10}\b/);
    const nameMatch = text.match(/(?:name|naam)\s+([a-zA-Z ]{2,30})/i);
    const vals = {
      name: nameMatch ? nameMatch[1].trim() : 'Bharat Pawar',
      email: emailMatch ? emailMatch[0] : 'user@example.com',
      phone: phoneMatch ? phoneMatch[0] : '9876543210',
    };
    return {
      kind: 'fill_form',
      dontSend,
      summary: `Filling form fields (name/email/phone)${dontSend ? ' [No Submit]' : ''}`,
      script: `(() => {
        const vals = ${JSON.stringify(vals)};
        let filled = 0;
        for (const el of document.querySelectorAll('input, textarea, select')) {
          const hint = ((el.name || '') + ' ' + (el.id || '') + ' ' + (el.placeholder || '') + ' ' + (el.getAttribute('aria-label') || '')).toLowerCase();
          if (el.tagName === 'SELECT' && el.options.length > 1) { el.selectedIndex = 1; el.dispatchEvent(new Event('change', { bubbles: true })); filled++; continue; }
          let v = '';
          if (hint.includes('email') || el.type === 'email') v = vals.email;
          else if (hint.includes('phone') || hint.includes('mobile') || el.type === 'tel') v = vals.phone;
          else if (hint.includes('name')) v = vals.name;
          if (v) { el.focus(); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); filled++; }
        }
        return 'Filled ' + filled + ' form fields.';
      })()`,
    };
  }

  // 4. Contextual Reply (Gmail / LinkedIn / Chat) with "type but don't send" guard
  if (lower.includes('reply') || lower.includes('gmail') || lower.includes('linkedin') || dontSend) {
    const draft = 'Thank you for reaching out! I have reviewed the details and will follow up shortly.';
    return {
      kind: 'contextual_reply',
      dontSend,
      summary: dontSend ? 'Typed reply in compose box (NOT sent per constraint)' : 'Drafted contextual reply',
      script: `(() => {
        const box = document.querySelector('[contenteditable="true"], textarea, input[type="text"]');
        if (!box) return 'No editable reply box found on page.';
        box.focus();
        if (box.isContentEditable) box.innerText = ${JSON.stringify(draft)};
        else box.value = ${JSON.stringify(draft)};
        box.dispatchEvent(new Event('input', { bubbles: true }));
        return ${dontSend ? "'Typed reply without sending.'" : "'Typed reply into active compose box.'"};
      })()`,
    };
  }

  // 5. E-Commerce Automation (Add to Cart / Checkout)
  if (lower.includes('cart') || lower.includes('checkout') || lower.includes('kharid') || lower.includes('buy')) {
    const isCheckout = lower.includes('checkout') || lower.includes('proceed');
    return {
      kind: 'ecommerce',
      dontSend: true,
      summary: isCheckout ? 'Clicking Checkout button' : 'Adding item to Cart',
      script: `(() => {
        const btns = Array.from(document.querySelectorAll('button, a, input[type="submit"]'));
        const target = btns.find(b => /${isCheckout ? 'checkout|proceed|place order' : 'add to cart|add to bag'}/i.test((b.innerText || b.value || '')));
        if (!target) return 'Cart/Checkout button not found on this page.';
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        target.click();
        return 'Clicked: ' + (target.innerText || target.value || 'action button').trim();
      })()`,
    };
  }

  // 6. Dynamic Interaction (modals, dropdowns, hover/hidden elements)
  return {
    kind: 'interact',
    dontSend,
    summary: `Running page interaction: "${text}"`,
    script: `(() => {
      const q = ${JSON.stringify(lower)};
      const els = Array.from(document.querySelectorAll('button, a, summary, [role="button"], select'));
      const hit = els.find(e => (e.innerText || '').toLowerCase().includes(q));
      if (hit) { hit.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); hit.click(); return 'Interacted with: ' + hit.innerText.trim(); }
      return 'Page title: ' + document.title;
    })()`,
  };
}
