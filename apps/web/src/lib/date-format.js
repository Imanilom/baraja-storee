const DATE_FORMAT_OPTIONS = {
  day: '2-digit',
  month: '2-digit',
  year: '2-digit'
};

export const formatDate = (value) => {
  if (!value) return '-';
  const dateOnly = typeof value === 'string' && /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (dateOnly) {
    const [, year, month, day] = dateOnly;
    const parsedDate = new Date(Number(year), Number(month) - 1, Number(day));
    if (
      parsedDate.getFullYear() !== Number(year) ||
      parsedDate.getMonth() !== Number(month) - 1 ||
      parsedDate.getDate() !== Number(day)
    ) return '-';
    return `${day}/${month}/${year.slice(-2)}`;
  }

  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '-'
    : date.toLocaleDateString('id-ID', DATE_FORMAT_OPTIONS);
};

export const formatDateTime = (value) => {
  if (!value) return '-';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '-'
    : `${date.toLocaleDateString('id-ID', DATE_FORMAT_OPTIONS)} ${date.toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit'
    })}`;
};
