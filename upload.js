export async function uploadWav(blob, endpoint, filename = 'processed.wav', { timeout = 30000 } = {}) {
  if (!(blob instanceof Blob) || !blob.size) throw new Error('No processed WAV available');
  const url = new URL(endpoint);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost','127.0.0.1'].includes(url.hostname))) throw new Error('Use an HTTPS API URL');
  if (url.username || url.password) throw new Error('Do not include credentials in the URL');
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), timeout);
  try {
    const form = new FormData(); form.append('file', blob, filename);
    const result = await fetch(url.href, {method:'POST', body:form, signal:controller.signal, credentials:'omit'});
    if (!result.ok) throw new Error(`Upload failed: HTTP ${result.status}`);
    return {status:result.status};
  } finally { clearTimeout(timer); }
}
