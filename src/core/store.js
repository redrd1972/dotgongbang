// 브라우저에 남기는 설정. 저장소를 쓸 수 없는 환경에서도 조용히 동작한다.

const PREFIX = 'dotgongbang.';

export function loadSetting(key, fallback) {
  try {
    const text = localStorage.getItem(PREFIX + key);
    return text === null ? fallback : JSON.parse(text);
  } catch {
    return fallback;
  }
}

export function saveSetting(key, value) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // 저장소가 막혀 있거나 가득 찼다. 설정은 이번 실행 동안만 유지된다.
  }
}
