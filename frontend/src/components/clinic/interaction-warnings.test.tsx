import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { type InteractionCheck, InteractionWarnings } from './interaction-warnings';

const check = (severity: 'MAJOR' | 'MINOR'): InteractionCheck => ({
  checkedAt: '2026-11-26T10:00:00Z', dataLoaded: true, disclaimer: 'Interaction checks use only approved entries from licensed sources and do not replace clinical judgement.',
  warnings: [{ interactionId: 'w1', severity, blocking: severity === 'MAJOR', substances: ['examplomycin', 'testazepam'], between: { a: 'Testazepam', b: 'Examplomycin', withExisting: true }, summary: 'Synthetic summary.', management: 'Synthetic management.', citation: 'Synthetic Formulary §1.1', source: { name: 'Synthetic source', version: 'v1', licenceReference: 'L-1' }, reviewedBy: { name: 'Dr Test', credentials: 'DVM', reviewedAt: '2026-11-01T00:00:00Z' } }],
});

describe('Interaction warnings', () => {
  it('shows source, citation, reviewer and disclaimer, and asks for a reason on blocking warnings', () => {
    render(<InteractionWarnings check={check('MAJOR')} reason="" onReason={vi.fn()} />);
    expect(screen.getByText(/Major: Testazepam \+ Examplomycin \(current medication\)/)).toBeTruthy();
    expect(screen.getByText(/Synthetic source v1 · Synthetic Formulary §1.1 · Reviewed by Dr Test, DVM/)).toBeTruthy();
    expect(screen.getByText(/do not replace clinical judgement/)).toBeTruthy();
    expect(screen.getByLabelText('Reason for overriding interaction warnings')).toBeTruthy();
  });
  it('minor warnings are information only', () => {
    render(<InteractionWarnings check={check('MINOR')} reason="" onReason={vi.fn()} />);
    expect(screen.getByText(/Minor:/)).toBeTruthy();
    expect(screen.queryByLabelText('Reason for overriding interaction warnings')).toBeNull();
  });
});
