/** "Гук Олег Вікторович" → "Гук О.В.": the surname and initials, as on the documents. */
export function shortName(fullName: string) {
  const [surname = '', ...rest] = fullName.trim().split(/\s+/);
  // Initials may come typed already, together («О.В.») or apart («О. В.»): each counts as a name.
  const names = rest.flatMap((part) => part.split('.')).filter(Boolean);
  const initials = names.map((name) => `${name[0]!.toLocaleUpperCase('uk')}.`).join('');
  return initials ? `${surname} ${initials}` : surname;
}
