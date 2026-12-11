export const stages = ['Intake', 'In production', 'In review', 'Delivered'];

export function dayOffset(days, now = new Date()) {
  const date = new Date(now);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function demoData(now) {
  const project = (id, title, client, owner, stage, days, allocatedHours, blocker, description, color) => ({
    id, title, client, owner, stage, due: dayOffset(days, now), allocatedHours, blocker, description, color
  });
  const handover = (id, projectId, title, from, to, days, duration, requires = [], forecast = null, delivered = null) => ({
    id, projectId, title, from, to, committed: dayOffset(days, now), duration, requires,
    forecast: forecast === null ? null : dayOffset(forecast, now),
    delivered: delivered === null ? null : dayOffset(delivered, now),
    evidence: delivered === null ? '' : 'Demo: recipient checked the shared handoff package.',
    revision: 0, revisionNote: null
  });

  return {
    revision: 0,
    people: [
      { name: 'Maya Chen', role: 'Creative lead', capacity: 28 },
      { name: 'Jordan Lee', role: 'Designer', capacity: 32 },
      { name: 'Aisha Rahman', role: 'Production lead', capacity: 24 },
      { name: 'Daniel Tan', role: 'Developer', capacity: 30 }
    ],
    projects: [
      project('SF-101', 'Brand identity refresh', 'Form & Field', 'Maya Chen', 'In review', 8, 18,
        '', 'Review the revised identity and hand over the approved brand toolkit.', 'lilac'),
      project('SF-102', 'Retail packaging launch', 'Northstar Coffee', 'Aisha Rahman', 'In production', 4, 26,
        'Approved dieline dimensions have not been handed over', 'Deliver print-ready artwork and proof sign-off for three cartons.', 'peach'),
      project('SF-103', 'E-commerce website', 'Good Habit', 'Daniel Tan', 'In production', 7, 22,
        '', 'Build and QA responsive storefront templates for a staged launch.', 'blue'),
      project('SF-104', 'Social content kit', 'Lumen Studio', 'Maya Chen', 'Intake', 11, 15,
        '', 'Create reusable social templates and hand off usage guidelines.', 'mint'),
      project('SF-105', 'Event landing page', 'Common Ground', 'Jordan Lee', 'Delivered', -3, 10,
        '', 'Design and launch a responsive event landing page.', 'blue')
    ],
    handovers: [
      handover('H-101', 'SF-101', 'Identity review package', 'Jordan Lee', 'Maya Chen', 1, 1),
      handover('H-102', 'SF-101', 'Approved brand toolkit', 'Maya Chen', 'Client', 6, 3, ['H-101']),
      handover('H-201', 'SF-102', 'Approved carton dieline', 'Aisha Rahman', 'Jordan Lee', -1, 0, [], 3),
      handover('H-202', 'SF-102', 'Print-ready artwork', 'Jordan Lee', 'Aisha Rahman', 2, 2, ['H-201']),
      handover('H-203', 'SF-102', 'Proof sign-off', 'Aisha Rahman', 'Client', 4, 2, ['H-202']),
      handover('H-301', 'SF-103', 'Responsive storefront designs', 'Jordan Lee', 'Daniel Tan', 1, 1),
      handover('H-302', 'SF-103', 'Staging build', 'Daniel Tan', 'Maya Chen', 5, 3, ['H-301']),
      handover('H-303', 'SF-103', 'QA and launch package', 'Maya Chen', 'Client', 7, 2, ['H-302']),
      handover('H-401', 'SF-104', 'Signed template brief', 'Maya Chen', 'Jordan Lee', 3, 1),
      handover('H-402', 'SF-104', 'Social template kit', 'Jordan Lee', 'Client', 10, 5, ['H-401']),
      handover('H-501', 'SF-105', 'Live page handover', 'Daniel Tan', 'Client', -3, 1, [], null, -3)
    ],
    proposals: [],
    tasks: [],
    events: []
  };
}
