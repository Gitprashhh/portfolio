// Project list for the work carousel + project pages.
// Facts come from the project notes. An empty client hides the CLIENT line.
export const PROJECTS = [
  {
    id: 'chitra', short: 'Chitra App', accent: '#ff6a32', title: 'Chitra', cat: 'Film-grade colour app for Android', client: 'My own app', year: '2026', portrait: true, cta: 'TRY THE APP LIVE',
    brief: 'A darkroom for your phone: real film looks, grain and glow for photos and video, all on one dial. Private by design, it has no internet permission.',
    role: 'Idea, design, engine, launch film', tools: 'Kotlin · GPU shaders',
    app: {
      page: 'https://github.com/Gitprashhh/chitra', releases: 'https://api.github.com/repos/Gitprashhh/chitra/releases?per_page=5',
      apk: 'https://github.com/Gitprashhh/chitra/releases/download/v1.4-beta/Chitra-1.4-beta.apk', version: '1.4 BETA', mb: 170,   // used until GitHub answers with a newer one
      qr: ['11111110010011101001001111111', '10000010001110111101001000001', '10111010111011101010001011101', '10111010011101110011101011101', '10111010001000110001001011101', '10000010010001010001101000001', '11111110101010101010101111111', '00000000111011100101000000000', '11101111101100100101111000100', '10010000001100101100101001001', '00100011010001001010011010111', '10111000100100011110100110010', '00111010100010000100111001011', '11100000000111001111111001001', '10001110011110100110001011011', '11110101100011110110111001010', '00010110100100111101101101011', '00010100001100101000011001101', '10001111110001001010010110011', '01101101001100010101111111010', '10011111000010011101111110000', '00000000101111001001100010111', '11111110101110100011101011011', '10000010101011100100100011010', '10111010110100101100111110011', '10111010011100101000100110111', '10111010111001000011000111001', '10000010110100001101110010010', '11111110100010011111110110011'],   // the page above, made by tools/bake_chitra.py
    },
  },
  {
    id: 'dot', short: 'Dot', accent: '#9a8cff', title: 'Dot', tame: 1, cat: 'Portfolio trailer · Seamless loop', client: 'Personal project', year: '2026', portrait: true,
    brief: 'One dot opens into glass, a cursor, this website and a late-night TV, then folds back into the same dot. Every word melts into the next, and the film loops without a cut.',
    role: 'Concept, motion, shaders, sound', tools: 'GLSL shaders · original score',
  },
  {
    id: 'pan', short: 'Pan-India', accent: '#5cc4ff', title: 'Pan-India Deliveries', cat: 'Photoreal 3D Earth · Data viz', client: 'Think Health', year: '2026',
    brief: 'A year of deliveries flown across a photoreal 3D Earth. The camera dives state by state, landmarks rise out of the map and counters tally shipments and products straight from the sales sheet.',
    role: 'Concept, 3D, motion, data pipeline', tools: 'WebGL · data visualisation',
  },
  {
    id: 'zoll', short: 'ZOLL AED', accent: '#b6e34d', title: 'ZOLL AED Plus', cat: 'Product film · SaaS-style motion', client: 'Think Health × ZOLL', year: '2026',
    brief: 'The ZOLL AED Plus told through its key features in clean SaaS-style motion: cinematic hero shots, real photo cutouts and UI callouts, all timed to a cue sheet.',
    role: 'Direction, motion design, edit', tools: 'Motion design · photo compositing',
  },
  {
    id: 'wrapped', short: 'Wrapped', accent: '#ff74b4', title: 'Think Health Wrapped', cat: 'Stats reel · Shaders', client: 'Think Health', year: '2026', portrait: true,
    brief: 'A Spotify-Wrapped style year in numbers for Instagram, with a thermal-camera shader look and 3D icons.',
    role: 'Concept, motion, shader look', tools: 'GLSL shaders',
  },
  {
    id: 'doc', short: 'Documentary', accent: '#ff8f52', title: 'Documentary Edit', cat: 'Doc-style motion graphics', client: '', year: '2026',
    brief: 'Explainer-documentary motion: animated title cards, kinetic type with marker highlights, date slabs, satellite map flies and photo boards.',
    role: 'Edit, motion graphics', tools: 'Editing · motion graphics',
  },
  {
    id: 'philips', short: 'Philips FRx', accent: '#58c9dc', title: 'Philips HeartStart FRx', cat: 'Product film · 2.5D', client: 'Think Health × Philips', year: '2026',
    brief: 'The FRx defibrillator’s key features, with real product photos rigged in 2.5D and a cinematic hero shot.',
    role: 'Motion design, edit', tools: '2.5D photo rig',
  },
  {
    id: 'dyk', short: 'DYK Series', accent: '#ffb765', title: 'Did You Know? Ep. 4', cat: 'Explainer series', client: 'Think Health', year: '2026', portrait: true,
    brief: 'An episodic explainer series in a documentary look. Each episode is driven by a script file, with transitions and voice-over timing built into the system.',
    role: 'Series design, motion, edit', tools: 'Motion graphics · VO edit',
  },
  {
    id: 'scba', short: 'SCBA', accent: '#f0dc4a', title: 'SCBA Explainer', cat: 'Explainer · Callouts', client: 'Think Health', year: '2026', portrait: true,
    brief: 'How a breathing apparatus works: footage cleaned up frame by frame, labels repainted and precise callouts on top.',
    role: 'Motion design, clean-up', tools: 'Clean-up · compositing',
  },
  {
    id: 'stretcher', short: 'Stretcher', accent: '#ff7f5c', title: 'Stretcher Fold', cat: 'Tutorial · CSS 3D', client: 'Think Health', year: '2026', portrait: true,
    brief: 'A folding-stretcher tutorial built from hinged photo panels that fold in real 3D space, in a light Pinterest-style look.',
    role: 'Motion design, 3D rig', tools: 'CSS 3D',
  },
];
