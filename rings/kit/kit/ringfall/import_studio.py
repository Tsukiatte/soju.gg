# ringfall engine (soju.gg/rings render pack)
pass
import json
import os
import re
import subprocess
import sys
HERE = os.path.dirname(os.path.abspath(__file__))
def main():
    if len(sys.argv) < 3:
        raise SystemExit(__doc__)
    ep_file, song_file = sys.argv[1], sys.argv[2]
    with open(ep_file, encoding='utf8') as fh:
        ep = json.load(fh)
    if 'studio' not in ep or not ep.get('sim', {}).get('plan') or not ep.get('music', {}).get('grid'):
        raise SystemExit('%s is not a ring studio episode file' % ep_file)
    if not os.path.isfile(song_file):
        raise SystemExit('song not found: %s' % song_file)
    ep_id = re.sub(r'[^A-Za-z0-9_-]', '', str(ep['id'])) or 'ep_studio'
    ep['id'] = ep_id
    dst = os.path.join(HERE, 'episodes', ep_id + '.json')
    if os.path.exists(dst) and '--replace' not in sys.argv:
        raise SystemExit('episodes/%s.json already exists. Rename the episode in the studio, or add --replace.' % ep_id)
    stem = re.sub(r'[^A-Za-z0-9_-]+', '_', os.path.splitext(os.path.basename(song_file))[0]).strip('_') or 'song'
    rel = 'music/%s/%s.wav' % (ep_id, stem)
    wav = os.path.join(HERE, *rel.split('/'))
    os.makedirs(os.path.dirname(wav), exist_ok=True)
    r = subprocess.run(['ffmpeg', '-y', '-hide_banner', '-loglevel', 'error', '-i', song_file, '-ac', '2', '-ar', '44100', wav])
    if r.returncode or not os.path.isfile(wav):
        raise SystemExit('ffmpeg could not read %s' % song_file)
    ep['music']['file'] = rel
    with open(dst, 'w', encoding='utf8') as fh:
        json.dump(ep, fh, indent=1, ensure_ascii=False)
    plan = ep['sim']['plan']
    beat = 60.0 / ep['music']['grid']['bpm']
    print('wrote episodes/%s.json: %d sections, the count reaches 0 at %.1f s' % (ep_id, len(plan), (plan[-1][0] + plan[-1][1]) * beat))
    print('song  %s' % rel)
    print('next  python build.py %s --workers 7' % ep_id)
if __name__ == '__main__':
    main()
