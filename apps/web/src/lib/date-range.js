export const formatDateInput = (date) => {
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 10);
};

export const getDateRange = (dateValue, period) => {
  const selectedDate = new Date(`${dateValue}T12:00:00`);
  const start = new Date(selectedDate);
  start.setHours(0, 0, 0, 0);

  if (period === 'weekly') {
    const daysSinceSaturday = (start.getDay() + 1) % 7;
    start.setDate(start.getDate() - daysSinceSaturday);
  } else if (period === 'monthly') {
    start.setDate(1);
  }

  const end = new Date(start);
  if (period === 'weekly') {
    end.setDate(end.getDate() + 7);
    end.setMilliseconds(end.getMilliseconds() - 1);
  } else if (period === 'monthly') {
    end.setMonth(end.getMonth() + 1, 0);
    end.setHours(23, 59, 59, 999);
  } else {
    end.setDate(end.getDate() + 1);
    end.setMilliseconds(end.getMilliseconds() - 1);
  }

  return {
    startDate: formatDateInput(start),
    endDate: formatDateInput(end)
  };
};
