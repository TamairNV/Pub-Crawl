import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';

// Upload one photo/video through the chunked media endpoint (shrinks big photos on the phone first) and wait
// until the server has processed it. Extra form fields (e.g. hunt_mission_id) are passed through.
const CHUNK = 8 * 1024 * 1024;

async function shrink(file: File): Promise<{ blob: Blob; name: string }> {
  if (!file.type.startsWith('image/') || file.size <= 2.5 * 1024 * 1024) return { blob: file, name: file.name };
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' } as any);
    const scale = Math.min(1, 2560 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    const blob: Blob | null = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.88));
    if (blob && blob.size < file.size) return { blob, name: file.name.replace(/\.[^.]+$/, '') + '.jpg' };
  } catch { /* can't decode here: send the original */ }
  return { blob: file, name: file.name };
}

export async function uploadOne(http: HttpClient, eventId: string, file: File, extra: Record<string, string> = {},
                                onProgress?: (pct: number) => void): Promise<void> {
  const id = crypto.randomUUID();
  const { blob, name } = await shrink(file);
  const total = Math.max(1, Math.ceil(blob.size / CHUNK));
  for (let i = 0; i < total; i++) {
    const fd = new FormData();
    fd.append('event_id', eventId); fd.append('file_uuid', id); fd.append('chunk_index', String(i));
    fd.append('total_chunks', String(total)); fd.append('size', String(blob.size)); fd.append('name', name);
    Object.entries(extra).forEach(([k, v]) => fd.append(k, v));
    fd.append('chunk', blob.slice(i * CHUNK, Math.min(blob.size, (i + 1) * CHUNK)), name);
    let tries = 0;
    while (true) {
      try { await firstValueFrom(http.post('/api/media/upload-chunk', fd)); break; }
      catch (e: any) {
        if (e?.status && e.status < 500 && e.status !== 429) throw e;
        if (++tries >= 5) throw e;
        await new Promise(r => setTimeout(r, Math.min(15000, 600 * 2 ** tries)));
      }
    }
    onProgress?.(Math.round(((i + 1) / total) * 90));
  }
  const deadline = Date.now() + 10 * 60 * 1000;
  while (Date.now() < deadline) {
    await new Promise(r => setTimeout(r, 1200));
    try {
      const st: any = await firstValueFrom(http.get(`/api/media/status?file_uuid=${id}`));
      if (st?.received?.status === 'done') { onProgress?.(100); return; }
      if (st?.received?.status === 'error') throw new Error(st.received.error || 'Failed');
    } catch (e: any) { if (e?.message && e.message !== 'Failed' && !e.status) throw e; }
  }
  throw new Error('Took too long');
}
