export function gradeLabel(grade: number, term: 'first' | 'second'): string {
  return `${['一', '二', '三', '四', '五', '六'][grade - 1] ?? grade}年级${term === 'first' ? '上' : '下'}册`;
}
