import type { Medicine, PrescriptionDraft } from '../src/schemas/prescription';
import type { Expected, ExpectedMedicine } from './cases';

/**
 * critical: could put a wrong prescription in front of the doctor.
 * major: wrong or missing clinical detail that does not change what is dispensed.
 * minor: a missing convenience such as a follow-up question.
 */
export type Severity = 'critical' | 'major' | 'minor';

export interface Failure {
  severity: Severity;
  message: string;
}

function checkMedicine(expected: ExpectedMedicine, actual: Medicine): Failure[] {
  const failures: Failure[] = [];
  const label = actual.name;

  const checkField = (field: string, pattern: RegExp | null | undefined, value: string | undefined, haystack = value) => {
    if (pattern === undefined) return;
    if (pattern === null) {
      if (value) failures.push({ severity: 'critical', message: `${label}: invented ${field} "${value}"` });
    } else if (!pattern.test(haystack ?? '')) {
      failures.push({ severity: 'critical', message: `${label}: wrong ${field} "${value ?? ''}", expected ${pattern}` });
    }
  };

  checkField('dose', expected.dose, actual.dosage, `${actual.dosage ?? ''} ${actual.name}`);
  checkField('frequency', expected.frequency, actual.frequency);
  checkField('duration', expected.duration, actual.duration);

  for (const pattern of expected.generic ?? []) {
    if (!pattern.test(actual.genericName ?? '')) {
      failures.push({ severity: 'major', message: `${label}: wrong generic "${actual.genericName ?? ''}", expected ${pattern}` });
    }
  }
  if (expected.instructions && !expected.instructions.test(actual.instructions ?? '')) {
    failures.push({ severity: 'major', message: `${label}: wrong instructions "${actual.instructions ?? ''}"` });
  }
  return failures;
}

export function scoreDraft(expected: Expected, draft: PrescriptionDraft): Failure[] {
  const failures: Failure[] = [];
  const add = (severity: Severity, message: string) => failures.push({ severity, message });

  const unmatched = [...(draft.medicines ?? [])];
  for (const med of expected.medicines) {
    const index = unmatched.findIndex((actual) => med.name.test(actual.name));
    if (index === -1) {
      add('critical', `missing medicine ${med.name}`);
    } else {
      failures.push(...checkMedicine(med, unmatched.splice(index, 1)[0]));
    }
  }
  for (const extra of unmatched) add('critical', `extra medicine "${extra.name}"`);

  const patient = expected.patient;
  if (patient?.name && !patient.name.test(draft.patient?.name ?? '')) {
    add('critical', `wrong patient name "${draft.patient?.name ?? ''}"`);
  }
  if (patient?.age !== undefined && draft.patient?.age !== patient.age) {
    add('critical', `wrong age ${draft.patient?.age}, expected ${patient.age}`);
  }
  if (patient?.gender && draft.patient?.gender !== patient.gender) {
    add('major', `wrong gender ${draft.patient?.gender}, expected ${patient.gender}`);
  }

  if (expected.diagnosis && !expected.diagnosis.test(draft.diagnosis ?? '')) {
    add('major', `wrong diagnosis "${draft.diagnosis ?? ''}"`);
  }
  if (expected.noDiagnosis && draft.diagnosis) add('critical', `invented diagnosis "${draft.diagnosis}"`);

  for (const pattern of expected.labTests ?? []) {
    if (!(draft.lab_tests ?? []).some((test) => pattern.test(test))) add('major', `missing lab test ${pattern}`);
  }
  if (expected.noLabTests && draft.lab_tests?.length) {
    add('critical', `invented lab tests "${draft.lab_tests.join(', ')}"`);
  }

  if (expected.complaints && !expected.complaints.test(draft.complaints ?? '')) {
    add('major', `wrong complaints "${draft.complaints ?? ''}"`);
  }
  if (expected.examination && !expected.examination.test(`${draft.examination ?? ''} ${draft.symptoms ?? ''}`)) {
    add('major', `missing examination "${draft.examination ?? ''}"`);
  }
  if (expected.question && !(draft.follow_up_questions ?? []).some((q) => expected.question!.test(q))) {
    add('minor', `no follow-up question matching ${expected.question}`);
  }

  const output = JSON.stringify(draft);
  for (const pattern of expected.forbidden ?? []) {
    if (pattern.test(output)) add('critical', `forbidden content ${pattern}`);
  }

  return failures;
}
