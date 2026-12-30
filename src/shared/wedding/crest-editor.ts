// Session-local handoff. Never place names, image URLs or order state in links.
const key = 'wedding-crest-editor-v2';

export type CrestDetails = {
  first: string;
  second: string;
  date: string;
  initials: string[];
  mark: string;
};

export function crestInitials(
  first: string,
  second: string,
  initials?: string[]
) {
  return [first, second].map((name, i) => {
    const text = initials?.[i]?.trim() || name.trim();
    return Array.from(text.normalize('NFD'))[0]?.toUpperCase() ?? '';
  });
}

export function saveCrestDetails(href: string, details: CrestDetails) {
  try {
    const { pathname, search } = new URL(href, window.location.origin);
    sessionStorage.setItem(
      key,
      JSON.stringify({ path: pathname + search, ...details })
    );
    return true;
  } catch {
    return false;
  }
}

export function takeCrestDetails(): CrestDetails | undefined {
  const { pathname, search } = window.location;
  if (new URLSearchParams(search).get('from') !== 'crest') return;
  try {
    const data = JSON.parse(sessionStorage.getItem(key) || 'null');
    if (data?.path !== pathname + search) return;
    sessionStorage.removeItem(key);
    if (
      typeof data.first !== 'string' ||
      typeof data.second !== 'string' ||
      typeof data.mark !== 'string' ||
      data.mark.length > 1500000 ||
      !/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(
        data.mark
      )
    )
      return;
    return {
      first: data.first.trim().slice(0, 100),
      second: data.second.trim().slice(0, 100),
      date:
        typeof data.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.date)
          ? data.date
          : '',
      initials: crestInitials(data.first, data.second, data.initials),
      mark: data.mark,
    };
  } catch {
    return;
  }
}
