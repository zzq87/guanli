// 防止会话失效时多个并发请求同时触发跳转，造成整页反复刷新
let lastRedirectAt = 0;

async function request(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
      ...(options.headers || {}),
    },
  });
  if (res.status === 401 && window.location.pathname !== '/unlock') {
    if (Date.now() - lastRedirectAt > 1000) {
      lastRedirectAt = Date.now();
      window.location.assign('/unlock');
    }
    throw new Error('会话已锁定，请重新解锁');
  }
  if (!res.ok) {
    let msg = `请求失败（${res.status}）`;
    try {
      const j = await res.json();
      if (j && j.error) msg = j.error;
    } catch {
      /* ignore */
    }
    throw new Error(msg);
  }
  const ct = res.headers.get('content-type') || '';
  return ct.includes('application/json') ? res.json() : res.text();
}

export const api = {
  get: (url) => request(url),
  post: (url, body) => request(url, { method: 'POST', body: JSON.stringify(body ?? {}) }),
  put: (url, body) => request(url, { method: 'PUT', body: JSON.stringify(body ?? {}) }),
  del: (url) => request(url, { method: 'DELETE' }),
};

// 把对象拼成查询串，自动跳过空值
export function qs(params = {}) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue;
    sp.set(k, v);
  }
  const s = sp.toString();
  return s ? `?${s}` : '';
}
