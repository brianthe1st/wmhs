// Official NESA/RTB module names used by this school.
// SWD in the source lists is stored as stream SOD in the system.

const CURRICULUM_MODULES = {
  3: {
    general: ['English', 'Kinyarwanda', 'Mathematics', 'SHE (Safety, Health and Environment)', 'Communication skills'],
    trades: {
      SOD: [
        'Basic Graphic Design',
        'Website Development',
        'Version Control',
        'JavaScript Fundamentals',
        'Project Requirements Analysis',
        'UI/UX Design',
        'Vue.JS Framework',
      ],
      NIT: [
        'Basic of Electricity',
        'C Programming Fundamentals',
        'CCTV System Installation',
        'IoT System Installation',
        'LAN Installation',
        'Network Fundamentals',
        'VoIP System Installation',
        'Electronic Fundamentals',
        'Wireless Network Indoor',
      ],
      MMP: [
        'Images Editing',
        'Graphic Design Production',
        'Design Fundamentals',
        'Video Editing',
        'Video Effects',
        'Artistic Drawing',
        'Camera Operation',
        'Sound Editing',
        'Fundamentals of Animation',
      ],
    },
  },
  4: {
    general: ['English', 'Kinyarwanda', 'Mathematics'],
    trades: {
      SOD: [
        'Database Development',
        'Data Structure and Algorithm Fundamentals',
        'Backend System Design',
        'PHP Programming',
        'Backend Application Development',
        'Windows Server Administration',
        'Basics of Networking',
      ],
      NIT: [
        'IoT System Development',
        'Fiber Optics Network Deployment',
        'Wireless Network Outdoor',
        'Wide Area Network',
        'IoT Web Application Development Using PHP',
        'Basics of Technical Drawing',
        'Database Development',
        'Windows Server Administration',
      ],
      MMP: [
        'Capturing Photographs',
        '2D Props Design',
        'Layout Design',
        'Lighting',
        '2D Character Design',
        'Sound Recording',
        'Storyboarding',
        'Animation Background Design',
        'Technical Drawing',
        'Advanced Artistic Drawing',
        'Script Development',
      ],
    },
  },
  5: {
    general: ['English', 'Kinyarwanda', 'Mathematics'],
    trades: {
      SOD: [
        'Blockchain Fundamentals',
        'Frontend Application Development using React.JS',
        'Mobile Application Development',
        'Machine Learning Application',
        'NoSQL Database Development',
        'DevOps Application',
        'Python Programming',
        'Quality Assurance Application',
      ],
      NIT: [
        'Zero Client Application',
        'Machine Learning Fundamentals',
        'Linux Server Administration',
        'Cyber Security',
        'Cloud Computing Technology in Data Center',
        'Python Programming Fundamentals',
      ],
      MMP: [
        'Video Production',
        'Motion Graphics',
        'Live Sound Reinforcement',
        'User Interface Design',
        'Metaverse, XR and Game Application',
        '3D Modelling',
        '2D Animation',
        'Audio Mixing',
      ],
    },
  },
};

// Old guessed modules that are not part of the official list. They are only removed
// when nothing has been attached to them yet, so real class work is never lost.
const STALE_MODULES = {
  SOD: {
    4: ['Web Development Basics'],
  },
};

// Old guessed names that should keep their IDs/work items/materials but adopt the official name.
const MODULE_ALIASES = {
  SOD: {
    4: { 'Database Design': 'Database Development' },
    5: {
      'Apply DevOps Techniques': 'DevOps Application',
      'Apply Machine Learning Fundamentals': 'Machine Learning Application',
      'Apply Python Programming Fundamentals': 'Python Programming',
      'Apply Quality Assurance': 'Quality Assurance Application',
      'Develop Frontend Application Using React.js': 'Frontend Application Development using React.JS',
      'Develop Mobile Application Using Flutter': 'Mobile Application Development',
      'Develop NoSQL Database': 'NoSQL Database Development',
      'Upper-Intermediate at Workplace English': 'English',
    },
  },
};

const PROGRAMMES = {
  SOD: 'Software Development',
  NIT: 'Networking and Internet Technology',
  MMP: 'Multimedia Production',
};

function normalizeStream(stream) {
  return String(stream || '').trim().toUpperCase();
}

function programmeName(stream) {
  return PROGRAMMES[normalizeStream(stream)] || stream;
}

// Modules are numbered in curriculum order (L5-SOD-M01 = the first module of that class),
// so the code shown in the classroom header is stable and needs no extra column.
function moduleCode(cls, moduleName, siblings = []) {
  const className = cls.class_name || cls.name || '';
  const official = modulesFor(cls.level, cls.stream);
  let index = official.indexOf(moduleName);
  if (index < 0) index = siblings.indexOf(moduleName);
  return index >= 0
    ? `${className}-M${String(index + 1).padStart(2, '0')}`
    : className;
}

function modulesFor(level, stream) {
  const key = Number(level);
  const group = CURRICULUM_MODULES[key];
  if (!group) return [];
  return [...(group.general || []), ...((group.trades && group.trades[normalizeStream(stream)]) || [])];
}

// Idempotent. Accepts a pg Client or Pool and an optional subset of classes.
async function seedCurriculumModules(db, onlyClasses) {
  const result = onlyClasses
    ? { rows: onlyClasses }
    : await db.query('SELECT id, level, stream FROM classes ORDER BY level, stream');

  let classesUpdated = 0;
  let renamed = 0;
  let inserted = 0;
  let removed = 0;

  for (const cls of result.rows) {
    const names = modulesFor(cls.level, cls.stream);
    if (!names.length) continue;

    const { rows: existing } = await db.query('SELECT id, name FROM modules WHERE class_id=$1', [cls.id]);
    const byName = new Map(existing.map(m => [m.name, m.id]));
    let changed = false;

    const staleNames = (STALE_MODULES[normalizeStream(cls.stream)] || {})[Number(cls.level)] || [];
    for (const staleName of staleNames) {
      const id = byName.get(staleName);
      if (!id) continue;
      const { rows: [usage] } = await db.query(
        `SELECT (SELECT count(*)::int FROM work_items w WHERE w.module_id=$1) AS work,
                (SELECT count(*)::int FROM materials x WHERE x.module_id=$1) AS materials,
                (SELECT count(*)::int FROM announcements a WHERE a.module_id=$1) AS announcements`,
        [id]
      );
      if (usage.work || usage.materials || usage.announcements) continue;
      await db.query('DELETE FROM modules WHERE id=$1', [id]);
      byName.delete(staleName);
      removed += 1;
      changed = true;
    }

    const aliases = (MODULE_ALIASES[normalizeStream(cls.stream)] || {})[Number(cls.level)] || {};
    for (const [oldName, newName] of Object.entries(aliases)) {
      const id = byName.get(oldName);
      if (!id || byName.has(newName)) continue;
      await db.query('UPDATE modules SET name=$1 WHERE id=$2', [newName, id]);
      byName.delete(oldName);
      byName.set(newName, id);
      renamed += 1;
      changed = true;
    }

    for (const name of names) {
      if (byName.has(name)) continue;
      const { rowCount } = await db.query(
        `INSERT INTO modules (name, class_id, approved)
         VALUES ($1, $2, TRUE)
         ON CONFLICT (name, class_id) DO NOTHING`,
        [name, cls.id]
      );
      inserted += rowCount;
      changed = true;
    }

    if (changed) classesUpdated += 1;
  }

  return { classesUpdated, renamed, inserted, removed };
}

module.exports = { CURRICULUM_MODULES, PROGRAMMES, modulesFor, programmeName, moduleCode, seedCurriculumModules };
