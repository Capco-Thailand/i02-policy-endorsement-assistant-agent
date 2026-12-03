import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ProposalPage } from './ProposalPage';
import type { Proposal } from '../lib/api';

const navigation = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => navigation }));

const proposal: Proposal = {
  id: 'PREVIEW',
  requestId: 'REQ',
  requesterId: 'OWNER',
  policyId: 'POL',
  status: 'PENDING_APPROVAL',
  binding: false,
  createdAt: '2027-01-01T00:00:00.000Z',
  requestedChange: {
    id: 'REQ',
    requesterId: 'OWNER',
    policyId: 'POL',
    createdAt: '2027-01-01T00:00:00.000Z',
    requestedEffectiveDate: '2027-03-01',
    changeType: 'ADDRESS',
    correspondenceAddress: 'New address',
  },
  current: {
    label: 'Synthetic',
    status: 'ACTIVE',
    effectiveDate: '2025-01-01',
    expiryDate: '2035-12-31',
    paymentFrequency: 'MONTHLY',
    coverages: [],
    beneficiaries: [],
  },
  comparison: {
    source: { kind: 'APPROVED_PROPOSAL', proposalId: 'APPROVED-1' },
    value: { changeType: 'ADDRESS', correspondenceAddress: 'Prior address' },
  },
  citations: [],
  impact: {
    status: 'UNCHANGED',
    premiumImpact: 'UNCHANGED',
    benefitImpact: 'UNCHANGED',
  },
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function renderProposal() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ProposalPage policyId="POL" proposalId="PREVIEW" />
    </QueryClientProvider>,
  );
}

it('FR-21 replacement preview offers a separate confirmation and retains its original link after save fails', async () => {
  const preview = {
    ...proposal,
    status: 'REPLACEMENT_PREVIEW',
    replacesProposalId: 'OLD',
  };
  const replace = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ error: 'REPLACEMENT_UNAVAILABLE' }, { status: 503 }),
    )
    .mockResolvedValueOnce(
      Response.json({ ...preview, status: 'PENDING_APPROVAL' }),
    );
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/proposals/PREVIEW')) {
        return Response.json(
          replace.mock.calls.length === 2
            ? { ...preview, status: 'PENDING_APPROVAL' }
            : preview,
        );
      }
      if (
        url.endsWith('/proposals/PREVIEW/replacement') &&
        init?.method === 'POST'
      )
        return replace();
      throw new Error('Unexpected request');
    }),
  );
  renderProposal();
  expect(await screen.findByText('Replacement preview')).toBeInTheDocument();
  expect(
    screen.getByRole('link', { name: 'Keep pending proposal' }),
  ).toHaveAttribute('href', '/policies/POL/proposals/OLD');
  expect(
    screen.getByRole('link', { name: 'View approved proposal APPROVED-1' }),
  ).toHaveAttribute('href', '/policies/POL/proposals/APPROVED-1');
  expect(
    screen.queryByRole('button', { name: 'Approve proposal' }),
  ).not.toBeInTheDocument();
  fireEvent.click(
    screen.getByRole('button', { name: 'Replace pending proposal' }),
  );
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Could not save the replacement',
  );
  expect(
    screen.getByRole('link', { name: 'Keep pending proposal' }),
  ).toBeInTheDocument();
  fireEvent.click(
    screen.getByRole('button', { name: 'Replace pending proposal' }),
  );
  expect(
    await screen.findByRole('button', { name: 'Approve proposal' }),
  ).toBeInTheDocument();
  expect(replace).toHaveBeenCalledTimes(2);
});

it('FR-21 stale approval focuses recovery and requires a fresh review', async () => {
  const decide = vi
    .fn()
    .mockResolvedValue(
      Response.json(
        { error: 'STALE_COMPARISON', proposalId: 'PREVIEW' },
        { status: 409 },
      ),
    );
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.endsWith('/proposals/PREVIEW')) return Response.json(proposal);
      if (url.endsWith('/proposals/PREVIEW/decision')) return decide();
      throw new Error('Unexpected request');
    }),
  );
  renderProposal();
  fireEvent.click(
    await screen.findByRole('button', { name: 'Approve proposal' }),
  );
  expect(
    await screen.findByRole('heading', { name: 'Comparison changed' }),
  ).toHaveFocus();
  expect(
    screen.getByRole('link', { name: 'Review a fresh proposal' }),
  ).toHaveAttribute(
    'href',
    '/policies/POL/request?replacementFor=PREVIEW&changeType=ADDRESS',
  );
  expect(
    screen.getByRole('button', { name: 'Approve proposal' }),
  ).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Reject proposal' })).toBeEnabled();
  expect(decide).toHaveBeenCalledTimes(1);
});

it.each([
  [
    'one pending',
    { error: 'PENDING_PROPOSAL', proposalId: 'WINNER' },
    'WINNER',
  ],
  [
    'several pending',
    { error: 'MULTIPLE_PENDING', proposalIds: ['WINNER', 'OTHER'] },
    'OTHER',
  ],
])('FR-21 recovers from presenting a draft with %s', async (_, body, id) => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json(body, { status: 409 })),
  );
  renderProposal();
  expect(
    await screen.findByRole('link', { name: `View pending proposal ${id}` }),
  ).toHaveAttribute('href', `/policies/POL/proposals/${id}`);
  if (id === 'WINNER')
    expect(navigation.replace).toHaveBeenCalledWith(
      '/policies/POL/proposals/WINNER',
    );
  expect(
    screen.queryByRole('button', { name: 'Try again' }),
  ).not.toBeInTheDocument();
});

it('FR-21 reloading the successful replacement result converges on the current decision', async () => {
  const preview = {
    ...proposal,
    status: 'REPLACEMENT_PREVIEW',
    replacesProposalId: 'OLD',
  };
  let confirmed = false;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.endsWith('/proposals/PREVIEW/replacement')) {
        confirmed = true;
        return Response.json({ ...preview, status: 'PENDING_APPROVAL' });
      }
      if (url.endsWith('/proposals/PREVIEW')) {
        return Response.json(
          confirmed ? { ...preview, status: 'APPROVED' } : preview,
        );
      }
      throw new Error('Unexpected request');
    }),
  );
  renderProposal();
  fireEvent.click(
    await screen.findByRole('button', { name: 'Replace pending proposal' }),
  );
  expect(
    await screen.findByText('Approved decision recorded'),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Approve proposal' }),
  ).not.toBeInTheDocument();
});
