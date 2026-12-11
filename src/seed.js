export const stages = ['Intake', 'In production', 'In review', 'Delivered'];
export const disciplines = ['Brand identity', 'Packaging design', 'Website development', 'Digital experience', 'Content & campaign'];

/**
 * Compute an ISO YYYY-MM-DD date string offset by calendar days from a base date.
 */
export function dayOffset(days, now = new Date()) {
  const date = new Date(now);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/**
 * Compute an ISO YYYY-MM-DD date string offset by studio working days (Mon-Fri).
 */
export function workDayOffset(workDays, fromDate) {
  const date = new Date(`${fromDate}T00:00:00Z`);
  if (workDays === 0) return fromDate;
  const step = workDays > 0 ? 1 : -1;
  let remaining = Math.abs(workDays);
  while (remaining > 0) {
    date.setUTCDate(date.getUTCDate() + step);
    const dow = date.getUTCDay();
    if (dow !== 0 && dow !== 6) remaining--;
  }
  return date.toISOString().slice(0, 10);
}

/**
 * Count working days (Mon-Fri) between earlier and later ISO dates (signed).
 */
export function workDayGap(earlier, later) {
  if (earlier === later) return 0;
  const start = new Date(`${earlier}T00:00:00Z`);
  const end = new Date(`${later}T00:00:00Z`);
  const step = start < end ? 1 : -1;
  let count = 0;
  const cursor = new Date(start);
  while ((step > 0 && cursor < end) || (step < 0 && cursor > end)) {
    cursor.setUTCDate(cursor.getUTCDate() + step);
    const dow = cursor.getUTCDay();
    if (dow !== 0 && dow !== 6) count += step;
  }
  return count;
}

/**
 * Realistic creative studio portfolio modeled on an independent creative,
 * branding, design, and development studio based in Indonesia.
 * Includes cross-project dependencies, shared-resource contention, and
 * realistic multi-stage handover chains.
 */
export function seedWorkspaceData(now = new Date()) {
  const project = (
    id,
    title,
    client,
    discipline,
    owner,
    stage,
    days,
    budgetTier,
    blocker,
    description,
    accent
  ) => ({
    id,
    title,
    client,
    discipline,
    owner,
    stage,
    due: dayOffset(days, now),
    budgetTier,
    blocker,
    description,
    accent
  });

  const handover = (
    id,
    projectId,
    title,
    from,
    to,
    days,
    duration,
    effortHours,
    skill,
    requires = [],
    forecast = null,
    delivered = null,
    evidence = ''
  ) => ({
    id,
    projectId,
    title,
    from,
    to,
    committed: dayOffset(days, now),
    duration,
    effortHours,
    skill,
    requires,
    forecast: forecast === null ? null : dayOffset(forecast, now),
    delivered: delivered === null ? null : dayOffset(delivered, now),
    evidence: delivered === null ? '' : (evidence || 'Recipient verified package in shared studio workspace.'),
    revision: 0,
    revisionNote: null
  });

  return {
    version: 2,
    revision: 0,
    calendarMode: 'calendar', // 'calendar' | 'working'
    studioName: 'KaryaPulse · Jakarta Creative Studio',
    people: [
      {
        name: 'Rina Kusuma',
        role: 'Creative Director',
        capacity: 32,
        reliability: 0.94,
        skills: ['branding', 'art-direction', 'strategy', 'review', 'qa']
      },
      {
        name: 'Dimas Pratama',
        role: 'Senior Brand & Packaging Designer',
        capacity: 34,
        reliability: 0.88,
        skills: ['packaging', 'branding', 'print', 'visual-design']
      },
      {
        name: 'Sari Wijaya',
        role: 'Production & Print Lead',
        capacity: 30,
        reliability: 0.83,
        skills: ['production', 'print', 'packaging', 'qa']
      },
      {
        name: 'Budi Santoso',
        role: 'Lead Web & Interactive Developer',
        capacity: 36,
        reliability: 0.91,
        skills: ['web', 'frontend', 'interactive', 'qa']
      },
      {
        name: 'Nadia Putri',
        role: 'UX/UI & Digital Experience Lead',
        capacity: 32,
        reliability: 0.90,
        skills: ['ux', 'ui', 'web', 'interactive', 'visual-design']
      },
      {
        name: 'Arif Hidayat',
        role: 'Motion & Visual Systems Designer',
        capacity: 32,
        reliability: 0.95,
        skills: ['motion', 'social', 'branding', 'visual-design', 'interactive']
      }
    ],
    projects: [
      project(
        'SF-101',
        'Brand identity refresh',
        'Senja Botanicals',
        'Brand identity',
        'Rina Kusuma',
        'In review',
        7,
        'Retainer',
        '',
        'Refresh visual identity, packaging-ready typography, and executive brand book for regional retail expansion.',
        'teal'
      ),
      project(
        'SF-102',
        'Retail packaging launch',
        'Kopi Nusantara',
        'Packaging design',
        'Sari Wijaya',
        'In production',
        4,
        'Flagship',
        'Vendor carton caliper revision delayed final dieline sign-off',
        'Deliver structural dielines, print-ready mechanical artwork, and press proofs for three flagship coffee cartons.',
        'terracotta'
      ),
      project(
        'SF-103',
        'Flagship e-commerce website',
        'RuangKarya Living',
        'Website development',
        'Budi Santoso',
        'In production',
        7,
        'Flagship',
        'Responsive checkout component annotations awaiting final UX handoff',
        'Build, integrate, and QA responsive storefront templates and product configurator for Q1 launch.',
        'cobalt'
      ),
      project(
        'SF-104',
        'Interactive launch microsite',
        'Kopi Nusantara',
        'Digital experience',
        'Nadia Putri',
        'In production',
        8,
        'Flagship',
        '',
        'Create an interactive 3D packaging showcase and tasting-notes web experience synchronized with the retail launch.',
        'amber'
      ),
      project(
        'SF-105',
        'Social & campaign content kit',
        'Loka Artisan',
        'Content & campaign',
        'Arif Hidayat',
        'Intake',
        12,
        'Standard',
        '',
        'Design modular launch reels, campaign templates, and motion guidelines for multi-channel rollout.',
        'sage'
      ),
      project(
        'SF-106',
        'Wellness summit landing page',
        'Nusa Wellness',
        'Website development',
        'Budi Santoso',
        'Delivered',
        -3,
        'Standard',
        '',
        'Design, develop, and launch the event registration microsite with analytics verification.',
        'sage'
      )
    ],
    handovers: [
      // SF-101: Senja Botanicals (Brand Identity)
      handover(
        'H-101', 'SF-101', 'Typography & color system', 'Dimas Pratama', 'Rina Kusuma',
        -2, 1, 8, 'branding', [], null, -2,
        'Rina verified Figma token library and print color profiles.'
      ),
      handover(
        'H-102', 'SF-101', 'Identity guidelines draft', 'Dimas Pratama', 'Rina Kusuma',
        1, 2, 10, 'branding', ['H-101']
      ),
      handover(
        'H-103', 'SF-101', 'Approved brand toolkit', 'Rina Kusuma', 'Client',
        6, 2, 8, 'art-direction', ['H-102']
      ),

      // SF-102: Kopi Nusantara (Retail Packaging Launch - Primary Critical Slip)
      handover(
        'H-201', 'SF-102', 'Approved carton dieline', 'Sari Wijaya', 'Dimas Pratama',
        -2, 0, 8, 'packaging', [], 2
      ),
      handover(
        'H-202', 'SF-102', 'Print-ready mechanical artwork', 'Dimas Pratama', 'Sari Wijaya',
        1, 2, 16, 'packaging', ['H-201']
      ),
      handover(
        'H-203', 'SF-102', 'Press proof & color sign-off', 'Sari Wijaya', 'Rina Kusuma',
        3, 1, 10, 'production', ['H-202']
      ),
      handover(
        'H-204', 'SF-102', 'Final print production pack', 'Sari Wijaya', 'Client',
        4, 1, 6, 'production', ['H-203']
      ),

      // SF-103: RuangKarya Living (E-Commerce Website - Missed UX Handover + Shared Dev)
      handover(
        'H-301', 'SF-103', 'Responsive storefront Figma specs', 'Nadia Putri', 'Budi Santoso',
        -1, 0, 12, 'ux', [], 1
      ),
      handover(
        'H-302', 'SF-103', 'Catalog visual banners & icons', 'Dimas Pratama', 'Budi Santoso',
        2, 2, 12, 'visual-design', []
      ),
      handover(
        'H-303', 'SF-103', 'Staging storefront build', 'Budi Santoso', 'Nadia Putri',
        5, 3, 18, 'web', ['H-301', 'H-302']
      ),
      handover(
        'H-304', 'SF-103', 'QA & production launch package', 'Budi Santoso', 'Client',
        7, 2, 10, 'qa', ['H-303']
      ),

      // SF-104: Kopi Nusantara Interactive Microsite (CROSS-PROJECT DEPENDENCY on SF-102 H-202!)
      handover(
        'H-401', 'SF-104', 'Interactive storyboard & motion spec', 'Nadia Putri', 'Arif Hidayat',
        1, 1, 10, 'interactive', []
      ),
      handover(
        'H-402', 'SF-104', '3D pack renders & WebGL textures', 'Arif Hidayat', 'Budi Santoso',
        4, 2, 8, 'motion', ['H-401', 'H-202']
      ),
      handover(
        'H-403', 'SF-104', 'Interactive microsite staging QA', 'Budi Santoso', 'Rina Kusuma',
        7, 2, 12, 'interactive', ['H-402']
      ),
      handover(
        'H-404', 'SF-104', 'Live digital experience launch', 'Nadia Putri', 'Client',
        8, 1, 6, 'ui', ['H-403']
      ),

      // SF-105: Loka Artisan (Intake - Healthy Buffer)
      handover(
        'H-501', 'SF-105', 'Signed creative brief & pillars', 'Rina Kusuma', 'Arif Hidayat',
        2, 1, 6, 'strategy', []
      ),
      handover(
        'H-502', 'SF-105', 'Modular social & motion templates', 'Arif Hidayat', 'Rina Kusuma',
        8, 4, 8, 'social', ['H-501']
      ),
      handover(
        'H-503', 'SF-105', 'Final campaign kit & playbook', 'Arif Hidayat', 'Client',
        11, 2, 4, 'social', ['H-502']
      ),

      // SF-106: Nusa Wellness (Delivered)
      handover(
        'H-601', 'SF-106', 'Event landing UI specification', 'Nadia Putri', 'Budi Santoso',
        -6, 1, 8, 'ui', [], null, -6,
        'Budi confirmed Figma specs and responsive breakpoints.'
      ),
      handover(
        'H-602', 'SF-106', 'Production site & analytics handover', 'Budi Santoso', 'Client',
        -3, 2, 10, 'web', ['H-601'], null, -3,
        'Client confirmed live registration URL and GA4 conversion events.'
      )
    ],
    proposals: [],
    tasks: [],
    events: [
      {
        id: 'evt-seed-1',
        action: 'Delivery verified',
        subject: 'Production site & analytics handover',
        projectId: 'SF-106',
        note: 'Client confirmed live registration URL and GA4 conversion events.',
        at: new Date(now.getTime() - 3 * 86_400_000).toISOString()
      },
      {
        id: 'evt-seed-2',
        action: 'Delivery verified',
        subject: 'Typography & color system',
        projectId: 'SF-101',
        note: 'Rina verified Figma token library and print color profiles.',
        at: new Date(now.getTime() - 2 * 86_400_000).toISOString()
      },
      {
        id: 'evt-seed-3',
        action: 'Risk detected',
        subject: 'Approved carton dieline (H-201)',
        projectId: 'SF-102',
        note: 'Committed handover missed by 2 days; downstream impact spans SF-102 and SF-104.',
        at: new Date(now.getTime() - 4 * 3_600_000).toISOString()
      }
    ]
  };
}
