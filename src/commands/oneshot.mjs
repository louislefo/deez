import { bridgeRequest, ensureBridgeReady, extractNowPlaying } from '../api/bridge-client.mjs';
import { searchDeezer } from '../api/deezer-public.mjs';
import { fmtSec, buildProgressBar } from '../ui/layout.mjs';

export function printHelp() {
  console.log('deez_ - Modern retro terminal client for Deezer Desktop\n');
  console.log('Usage:');
  console.log('  deez                     Launch full-screen interactive TUI');
  console.log('  deez setup               Patch Deezer Desktop bridge & create shortcuts');
  console.log('  deez restore             Restore stock Deezer Desktop');
  console.log('  deez status              Show currently playing track');
  console.log('  deez toggle|play|pause   Control playback');
  console.log('  deez next|prev           Skip track');
  console.log('  deez vol-up|vol-down     Adjust volume');
  console.log('  deez shuffle|repeat      Toggle shuffle / cycle repeat');
  console.log('  deez flow                Start Flow');
  console.log('  deez playlists           List your playlists');
  console.log('  deez search "<query>"    Search tracks');
  console.log('  deez play-id <trackId>   Play a track by ID');
}

export async function runOneShot(args) {
  const cmd = args[0].toLowerCase();

  if (cmd === 'help' || cmd === '--help' || cmd === '-h') {
    printHelp();
    return;
  }

  try {
    if (cmd !== 'search') {
      const ready = await ensureBridgeReady(12000);
      if (!ready) {
        console.error('Unable to start or reach Deezer in the background.');
        console.error('Run "deez setup" first if you have not patched Deezer Desktop yet.');
        process.exit(1);
      }
    }

    if (cmd === 'status') {
      const status = await bridgeRequest('GET', '/status');
      const np = extractNowPlaying(status);
      const stateTag = np.playing ? '[PLAYING]' : '[PAUSED]';
      console.log(`${stateTag} ${np.title}${np.artist ? ' - ' + np.artist : ''}`);
      console.log(`${fmtSec(np.elapsed)} ${buildProgressBar(np.elapsed, np.duration, 28)} ${fmtSec(np.duration)}`);
      return;
    }

    const controlMap = {
      toggle: 'play-pause', play: 'play', pause: 'pause',
      next: 'next', prev: 'prev', 'vol-up': 'vol-up',
      'vol-down': 'vol-down', shuffle: 'shuffle', repeat: 'repeat'
    };

    if (controlMap[cmd]) {
      const res = await bridgeRequest('POST', '/control', { action: controlMap[cmd] });
      console.log(res.ok ? `OK (${controlMap[cmd]})` : `Error: ${res.error || 'unknown'}`);
      return;
    }

    if (cmd === 'flow') {
      const res = await bridgeRequest('POST', '/flow', {});
      console.log(res.ok ? `Flow started (${res.method})` : `Error: ${res.error || 'unknown'}`);
      return;
    }

    if (cmd === 'playlists') {
      const res = await bridgeRequest('GET', '/playlists');
      (res.playlists || []).forEach((pl, i) => {
        const label = pl.id === 'loved' ? 'Favorites' : pl.title;
        console.log(`${String(i + 1).padStart(2, ' ')}. [${pl.id}] ${label}`);
      });
      return;
    }

    if (cmd === 'play-id') {
      const id = args[1];
      if (!id) { console.error('Usage: deez play-id <trackId>'); process.exit(1); }
      const res = await bridgeRequest('POST', '/play-track', { trackId: id });
      console.log(res.ok ? `Playing #${id} (${res.method})` : `Error: ${res.error || 'unknown'}`);
      return;
    }

    if (cmd === 'search') {
      const q = args.slice(1).join(' ').trim();
      if (!q) { console.error('Usage: deez search "<query>"'); process.exit(1); }
      const tracks = await searchDeezer('track', q);
      if (tracks.length === 0) { console.log('No results.'); return; }
      tracks.forEach((t, idx) => {
        console.log(`${String(idx + 1).padStart(2, ' ')}. [${t.id}] ${t.title} - ${t.artist?.name || '?'} (${fmtSec(t.duration)})`);
      });
      return;
    }

    printHelp();
  } catch (err) {
    console.error('Error:', err.message);
    process.exit(1);
  }
}
