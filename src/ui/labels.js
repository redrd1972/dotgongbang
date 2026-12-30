// 레이어를 구분하는 팔레트 컬러

export const LABELS = [
  { id: 0, name: '없음', color: null },
  { id: 1, name: '빨강', color: '#d9605a' },
  { id: 2, name: '주황', color: '#dd8a45' },
  { id: 3, name: '노랑', color: '#d0b13e' },
  { id: 4, name: '초록', color: '#6aa84f' },
  { id: 5, name: '하늘', color: '#4aa3b5' },
  { id: 6, name: '파랑', color: '#5b7fd6' },
  { id: 7, name: '보라', color: '#9a6fd0' },
  { id: 8, name: '회색', color: '#8c8c8c' },
];

export const labelColor = (id) => LABELS[id]?.color ?? null;
