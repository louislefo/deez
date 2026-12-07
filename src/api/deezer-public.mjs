export async function fetchDeezerPage(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  return {
    items: Array.isArray(json.data) ? json.data : [],
    next: typeof json.next === 'string' ? json.next : null,
    total: typeof json.total === 'number' ? json.total : null
  };
}

export async function searchDeezerPage(type, query, limit = 30) {
  const endpointMap = {
    track: 'search/track',
    album: 'search/album',
    artist: 'search/artist',
    playlist: 'search/playlist'
  };
  const ep = endpointMap[type] || 'search/track';
  const url = `https://api.deezer.com/${ep}?limit=${limit}&q=${encodeURIComponent(query)}`;
  return fetchDeezerPage(url);
}

export async function searchDeezer(type, query) {
  const page = await searchDeezerPage(type, query, 25);
  return page.items;
}

export async function fetchPublicCollectionPage(kind, id, limit = 40) {
  let url = '';
  if (kind === 'album') url = `https://api.deezer.com/album/${id}/tracks?limit=${limit}`;
  else if (kind === 'artist') url = `https://api.deezer.com/artist/${id}/top?limit=${limit}`;
  else if (kind === 'playlist') url = `https://api.deezer.com/playlist/${id}/tracks?limit=${limit}`;
  else return { items: [], next: null, total: 0 };
  return fetchDeezerPage(url);
}

export async function fetchUserPublicPlaylists(userId) {
  if (!userId) return [];
  const all = [];
  let nextUrl = `https://api.deezer.com/user/${userId}/playlists?limit=50`;
  try {
    for (let guard = 0; guard < 10 && nextUrl; guard++) {
      const page = await fetchDeezerPage(nextUrl);
      all.push(...page.items);
      nextUrl = page.next;
    }
  } catch {}
  return all;
}
