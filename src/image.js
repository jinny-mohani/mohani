// 휴대폰 사진을 올리기 전에 크기를 줄여요 (로딩을 빠르게, 기획안 결정 5번)
/**
 * keepAlpha: 배경이 투명한 PNG·WebP는 PNG로 그대로 (프로필 캐릭터처럼 투명해야 하는 그림 — 11.28).
 * JPEG로 바꾸면 투명한 곳이 검정이 돼요
 */
export function resizeImage(file, maxSize = 1280, quality = 0.8, { keepAlpha = false } = {}) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
      const w = Math.round(img.width * scale);
      const h = Math.round(img.height * scale);
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      canvas.getContext('2d').drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      const alpha = keepAlpha && /png|webp|gif/i.test(file.type || '');
      resolve(alpha
        ? { dataUrl: canvas.toDataURL('image/png'), mimeType: 'image/png' }
        : { dataUrl: canvas.toDataURL('image/jpeg', quality), mimeType: 'image/jpeg' });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('사진을 읽지 못했어요.'));
    };
    img.src = url;
  });
}
