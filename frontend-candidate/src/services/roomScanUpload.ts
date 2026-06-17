export async function uploadRoomScan(
  blob: Blob,
  sessionId: string,
  apiBase: string,
  token: string,
  onProgress?: (percent: number) => void
): Promise<{ recordingId: string }> {
  const authHeaders = {
    Authorization: `Bearer ${token}`,
  };
  const jsonHeaders = {
    ...authHeaders,
    'Content-Type': 'application/json',
  };

  const CHUNK_SIZE = 1024 * 1024; // 1 MB
  const totalChunks = Math.ceil(blob.size / CHUNK_SIZE);

  // 1. Init upload
  const initRes = await fetch(`${apiBase}/recordings/upload/init`, {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({
      sessionId,
      sessionType: 'room_scan',
      mimeType: blob.type || 'video/webm',
      totalChunks,
    }),
  });

  if (!initRes.ok) {
    throw new Error(`Upload init failed with status ${initRes.status}`);
  }

  const { recordingId } = (await initRes.json()) as { recordingId: string };

  // 2. Upload chunks
  for (let i = 0; i < totalChunks; i++) {
    const start = i * CHUNK_SIZE;
    const end = Math.min(start + CHUNK_SIZE, blob.size);
    const chunkBlob = blob.slice(start, end);

    const formData = new FormData();
    formData.append('recordingId', recordingId);
    formData.append('chunkIndex', String(i));
    formData.append('total', String(totalChunks));
    formData.append('file', chunkBlob);

    const chunkRes = await fetch(`${apiBase}/recordings/upload/chunk`, {
      method: 'POST',
      headers: authHeaders,
      body: formData,
    });

    if (!chunkRes.ok) {
      throw new Error(`Chunk ${i}/${totalChunks} upload failed with status ${chunkRes.status}`);
    }

    // 4. Report progress after each chunk
    if (onProgress) {
      onProgress(Math.round(((i + 1) / totalChunks) * 100));
    }
  }

  // 5. Finalize
  const finalizeRes = await fetch(`${apiBase}/recordings/upload/finalize`, {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ recordingId }),
  });

  if (!finalizeRes.ok) {
    throw new Error(`Upload finalize failed with status ${finalizeRes.status}`);
  }

  // 6. Return recordingId
  return { recordingId };
}
