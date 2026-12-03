import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ProposalPrepare } from './ProposalPrepare';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

afterEach(() => vi.unstubAllGlobals());

it.each([
  ['PROPOSAL_UNAVAILABLE', 'Could not save the proposal. Try again.'],
  ['CALCULATION_UNAVAILABLE', 'Could not calculate the proposal. Try again.'],
])(
  'FR-21 explains a retryable %s response specifically',
  async (error, message) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ error }, { status: 503 })),
    );
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ProposalPrepare policyId="POL" requestId="REQ" />
      </QueryClientProvider>,
    );
    const prepare = screen.getByRole('button', {
      name: 'Prepare proposal for review',
    });
    fireEvent.click(prepare);
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(prepare).toBeEnabled();
  },
);
