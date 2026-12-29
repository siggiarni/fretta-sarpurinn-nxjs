const dateParts = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "Atlantic/Reykjavik",
});

/** Formats an ISO date as "dd.MM.yyyy HH:mm" in Icelandic time. */
export function formatDate(iso: string): string {
  const p = Object.fromEntries(
    dateParts
      .formatToParts(new Date(iso))
      .map(({ type, value }) => [type, value]),
  );
  return `${p.day}.${p.month}.${p.year} ${p.hour}:${p.minute}`;
}
