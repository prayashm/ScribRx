/** @vitest-environment jsdom */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/preact';
import { RxCard } from '../components/RxCard';
import type { PrescriptionDraft } from '../schemas/prescription';

describe('RxCard rendering guards', () => {
  afterEach(() => cleanup());

  const baseDraft: PrescriptionDraft = {
    patient: { name: 'Ravi', age: 32, gender: 'M' },
    medicines: [{ name: 'Dolo 650', dosage: '650mg' }],
    lab_tests: [],
    follow_up_questions: [],
  };

  it('names the medicines that need a dose', () => {
    render(<RxCard draft={baseDraft} missingDoses={['Amoxicillin', 'Liv 52']} />);

    expect(screen.getByText(/Add a dose for Amoxicillin, Liv 52 to finalize/)).toBeTruthy();
  });

  it('shows no dose warning when nothing is missing', () => {
    render(<RxCard draft={baseDraft} missingDoses={[]} />);

    expect(screen.queryByText(/Add a dose/)).toBeNull();
  });

  it('does not render placeholder "string" literals', () => {
    const draft: PrescriptionDraft = {
      patient: { name: 'string' },
      diagnosis: 'string',
      medicines: [{ name: 'string', dosage: 'string', instructions: 'string' }],
      lab_tests: ['string'],
      notes: 'string',
      follow_up_questions: [],
    };

    const { container } = render(<RxCard draft={draft} />);

    expect(screen.queryAllByText(/\bstring\b/i).length).toBe(0);
    expect(container.textContent?.toLowerCase().includes('string')).toBe(false);
  });

  it('hides optional sections when values are empty/placeholder', () => {
    const draft: PrescriptionDraft = {
      patient: {},
      medicines: [{ name: 'Dolo 650', dosage: '650mg', frequency: '', instructions: 'undefined' }],
      lab_tests: [' ', 'null'],
      notes: ' ',
      follow_up_questions: [],
    };

    const { container } = render(<RxCard draft={draft} />);

    expect(!!screen.getByText('Dolo 650')).toBe(true);
    expect(container.textContent?.includes('🔬')).toBe(false);
    expect(container.textContent?.includes('📝')).toBe(false);
  });

  it('renders Finalize button when canFinalize=true and onFinalize is provided', () => {
    render(<RxCard draft={baseDraft} canFinalize onFinalize={() => {}} />);

    expect(screen.getByRole('button', { name: /Finalize & Share/i })).toBeDefined();
  });

  it('does not render Finalize button when canFinalize=false', () => {
    render(<RxCard draft={baseDraft} canFinalize={false} onFinalize={() => {}} />);

    expect(screen.queryByRole('button', { name: /Finalize & Share/i })).toBeNull();
  });

  it('does not render Finalize button when onFinalize is missing', () => {
    render(<RxCard draft={baseDraft} canFinalize />);

    expect(screen.queryByRole('button', { name: /Finalize & Share/i })).toBeNull();
  });

  it('shows "Generating..." when finalizing=true', () => {
    render(<RxCard draft={baseDraft} canFinalize onFinalize={() => {}} finalizing />);

    expect(screen.getByRole('button', { name: 'Generating...' })).toBeDefined();
  });
});
