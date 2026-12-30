export function shiftCutoff(day: string) { return new Date(day + "T18:30:00.000Z"); }
export function shiftSeconds(start: Date, end: Date, day: string) {
  return Math.max(0, Math.floor((Math.min(end.getTime(), shiftCutoff(day).getTime()) - start.getTime()) / 1000));
}
