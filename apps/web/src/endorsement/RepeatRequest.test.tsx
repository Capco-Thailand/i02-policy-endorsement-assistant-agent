import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { RequestForm } from './RequestForm';

const navigation = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => navigation }));

const policy = {
  id: 'POL',
  label: 'Synthetic',
  status: 'ACTIVE',
  effectiveDate: '2025-01-01',
  expiryDate: '2035-12-31',
  paymentFrequency: 'MONTHLY',
  beneficiaries: [],
};
const comparison = {
  source: { kind: 'APPROVED_PROPOSAL', proposalId: 'APPROVED-1' },
  value: {
    changeType: 'PAYMENT_FREQUENCY',
    paymentFrequency: 'ANNUAL',
  },
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('FR-21 approved comparison and duplicate recovery keep the entered values', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.endsWith('/policies/POL')) return Response.json({ policy });
      if (url.includes('/requests/context?')) {
        return Response.json({ status: 'AVAILABLE', comparison });
      }
      if (url.endsWith('/requests')) {
        return Response.json(
          { error: 'ALREADY_APPROVED', proposalId: 'APPROVED-1' },
          { status: 409 },
        );
      }
      throw new Error('Unexpected request');
    }),
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RequestForm policyId="POL" />
    </QueryClientProvider>,
  );
  fireEvent.change(await screen.findByLabelText('Change type'), {
    target: { value: 'PAYMENT_FREQUENCY' },
  });
  expect(
    await screen.findByRole('heading', { name: 'Latest approved proposal' }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('link', { name: 'View approved proposal APPROVED-1' }),
  ).toHaveAttribute('href', '/policies/POL/proposals/APPROVED-1');

  fireEvent.change(screen.getByLabelText('New payment frequency'), {
    target: { value: 'ANNUAL' },
  });
  fireEvent.change(screen.getByLabelText('Requested effective date'), {
    target: { value: '2027-02-01' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Record request' }));
  const outcome = await screen.findByRole('alert');
  expect(outcome).toHaveTextContent('This value was already approved');
  expect(outcome).toHaveFocus();
  expect(screen.getByLabelText('Requested effective date')).toHaveValue(
    '2027-02-01',
  );
  expect(screen.getByLabelText('New payment frequency')).toHaveValue('ANNUAL');
});

it('FR-21 routes one pending proposal to its review and lists several for recovery', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.endsWith('/policies/POL')) return Response.json({ policy });
      if (url.includes('changeType=PAYMENT_FREQUENCY')) {
        return Response.json({
          status: 'PENDING_PROPOSAL',
          proposalId: 'PENDING-1',
        });
      }
      if (url.includes('changeType=ADDRESS')) {
        return Response.json({
          status: 'MULTIPLE_PENDING',
          proposalIds: ['PENDING-2', 'PENDING-3'],
        });
      }
      throw new Error('Unexpected request');
    }),
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RequestForm policyId="POL" />
    </QueryClientProvider>,
  );
  const choice = await screen.findByLabelText('Change type');
  fireEvent.change(choice, { target: { value: 'PAYMENT_FREQUENCY' } });
  expect(
    await screen.findByRole('link', {
      name: 'View pending proposal PENDING-1',
    }),
  ).toHaveAttribute('href', '/policies/POL/proposals/PENDING-1');
  expect(navigation.replace).toHaveBeenCalledWith(
    '/policies/POL/proposals/PENDING-1',
  );
  fireEvent.change(choice, { target: { value: 'ADDRESS' } });
  expect(
    await screen.findByRole('link', {
      name: 'View pending proposal PENDING-3',
    }),
  ).toHaveAttribute('href', '/policies/POL/proposals/PENDING-3');
  expect(screen.getByRole('button', { name: 'Record request' })).toBeDisabled();
});

it('FR-21 prefills a replacement, locks its category, and records the edited date only as a request', async () => {
  const prefill = {
    id: 'REQ-OLD',
    policyId: 'POL',
    requesterId: 'OWNER',
    createdAt: '2027-01-01T00:00:00.000Z',
    changeType: 'PAYMENT_FREQUENCY',
    paymentFrequency: 'MONTHLY',
    requestedEffectiveDate: '2027-02-01',
  };
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/policies/POL')) return Response.json({ policy });
    if (
      url.includes(
        '/requests/context?changeType=PAYMENT_FREQUENCY&replacementFor=PENDING-1',
      )
    ) {
      return Response.json({
        status: 'AVAILABLE',
        comparison: {
          source: { kind: 'ORIGINAL_POLICY' },
          value: {
            changeType: 'PAYMENT_FREQUENCY',
            paymentFrequency: 'MONTHLY',
          },
        },
        prefill,
      });
    }
    if (url.endsWith('/requests?replacementFor=PENDING-1')) {
      return Response.json({
        request: {
          ...prefill,
          ...JSON.parse(String(init?.body)),
          id: 'REQ-NEW',
        },
        comparison,
      });
    }
    throw new Error('Unexpected request');
  });
  vi.stubGlobal('fetch', fetchMock);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RequestForm
        policyId="POL"
        replacement={{
          proposalId: 'PENDING-1',
          changeType: 'PAYMENT_FREQUENCY',
        }}
      />
    </QueryClientProvider>,
  );
  const change = await screen.findByLabelText('Change type');
  expect(change).toBeDisabled();
  expect(change).toHaveValue('PAYMENT_FREQUENCY');
  expect(screen.getByText('Original policy value')).toBeInTheDocument();
  expect(screen.getByLabelText('New payment frequency')).toHaveValue('MONTHLY');
  expect(screen.getByLabelText('Requested effective date')).toHaveValue(
    '2027-02-01',
  );
  fireEvent.change(screen.getByLabelText('Requested effective date'), {
    target: { value: '2027-03-01' },
  });
  fireEvent.click(
    screen.getByRole('button', { name: 'Record replacement request' }),
  );
  expect(
    await screen.findByText('Payment frequency · Annual → Monthly'),
  ).toBeInTheDocument();
  expect(screen.getByText('1 March 2027')).toBeInTheDocument();
  expect(
    screen.getByRole('link', { name: 'View approved proposal APPROVED-1' }),
  ).toHaveAttribute('href', '/policies/POL/proposals/APPROVED-1');
  expect(
    fetchMock.mock.calls.every(([url]) => !url.includes('/proposals/')),
  ).toBe(true);
});

it('FR-21 edits a matching recorded request in place with a refreshed comparison', async () => {
  let contextReads = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/policies/POL')) return Response.json({ policy });
      if (url.includes('/requests/context?')) {
        const proposalId = ++contextReads === 1 ? 'APPROVED-1' : 'APPROVED-2';
        return Response.json({
          status: 'AVAILABLE',
          comparison: {
            ...comparison,
            source: { kind: 'APPROVED_PROPOSAL', proposalId },
          },
        });
      }
      if (url.endsWith('/requests')) {
        return Response.json({
          request: { ...JSON.parse(String(init?.body)), id: 'REQ-1' },
          comparison,
        });
      }
      if (url.endsWith('/requests/REQ-1/eligibility')) {
        return Response.json({
          outcome: 'CAN_PROCEED',
          reasons: [],
          reasonCodes: [],
          nextStep: 'Review',
        });
      }
      if (url.endsWith('/requests/REQ-1/proposal')) {
        return Response.json(
          { error: 'ALREADY_APPROVED', proposalId: 'APPROVED-2' },
          { status: 409 },
        );
      }
      throw new Error('Unexpected request');
    }),
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RequestForm policyId="POL" />
    </QueryClientProvider>,
  );
  fireEvent.change(await screen.findByLabelText('Change type'), {
    target: { value: 'PAYMENT_FREQUENCY' },
  });
  await screen.findByRole('link', {
    name: 'View approved proposal APPROVED-1',
  });
  fireEvent.change(screen.getByLabelText('Requested effective date'), {
    target: { value: '2027-03-02' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Record request' }));
  fireEvent.click(
    await screen.findByRole('button', { name: /Check eligibility/ }),
  );
  fireEvent.click(
    await screen.findByRole('button', { name: 'Prepare proposal for review' }),
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Edit request' }));
  expect(await screen.findByLabelText('Requested effective date')).toHaveValue(
    '2027-03-02',
  );
  expect(screen.getByLabelText('New payment frequency')).toHaveValue('MONTHLY');
  expect(
    await screen.findByRole('link', {
      name: 'View approved proposal APPROVED-2',
    }),
  ).toBeInTheDocument();
});
