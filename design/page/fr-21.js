const query = new URLSearchParams(window.location.search);
const state = query.get('state');
const byId = (id) => document.getElementById(id);
const proposalPage = 'fr-21-proposal-review.html';
const requestPage = 'fr-21-request.html';
const firstDate = '2027-02-01';

function proposalLink(nextState, params = {}) {
  return (
    proposalPage + '?' + new URLSearchParams({ state: nextState, ...params })
  );
}

function setupRequest() {
  const form = byId('request-form');
  if (state === 'unavailable' || state === 'multiple') {
    byId(state).hidden = false;
    form.hidden = true;
    return;
  }

  const frequency = byId('frequency');
  const error = byId('frequency-error');
  if (state === 'original') {
    byId('source-label').textContent = 'Original policy value';
    byId('source-value').textContent = 'Monthly';
    byId('source-link').hidden = true;
    byId('next-state').value = 'original';
    frequency.value = 'annual';
  }
  if (state === 'replace') {
    byId('page-title').textContent =
      'Start a new request to replace your proposal';
    byId('request-back').textContent = '← Back to pending proposal';
    byId('request-back').href = proposalPage;
    byId('replacement-context').hidden = false;
    byId('next-state').value = 'preview';
    byId('request-action').textContent =
      'Check eligibility and review replacement';
  }

  frequency.addEventListener('change', () => {
    error.hidden = true;
    frequency.removeAttribute('aria-invalid');
  });
  form.addEventListener('submit', (event) => {
    if (state !== 'original' && frequency.value === 'annual') {
      event.preventDefault();
      error.hidden = false;
      frequency.setAttribute('aria-invalid', 'true');
      error.focus();
    }
    if (state === 'original' && frequency.value === 'monthly') {
      event.preventDefault();
      error.textContent =
        'Choose a frequency that differs from the original policy value.';
      error.hidden = false;
      frequency.setAttribute('aria-invalid', 'true');
      error.focus();
    }
  });
}

function dateLabel(date) {
  const parsed = new Date(date + 'T12:00:00Z');
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(Number.isNaN(parsed.getTime()) ? new Date(firstDate) : parsed);
}

function showOutcome(title, description, link, href) {
  byId('proposal-outcome').hidden = false;
  byId('outcome-title').textContent = title;
  byId('outcome-description').textContent = description;
  byId('outcome-link').textContent = link;
  byId('outcome-link').href = href;
  byId('outcome-link').hidden = false;
}

const proposalStates = {
  approved: { id: 'PRP-0408', label: 'Approved', date: '2027-01-01' },
  original: { id: 'PRP-0408', label: 'Pending your decision' },
  repeat: { id: 'PRP-0421', label: 'Pending your decision' },
  preview: { id: 'Replacement preview', label: 'Replacement preview' },
  'save-failed': { id: 'Replacement preview', label: 'Replacement preview' },
  saved: { id: 'PRP-0422', label: 'Pending your decision' },
  replaced: { id: 'PRP-0421', label: 'Replaced', date: firstDate },
  stale: { id: 'PRP-0421', label: 'Review required', date: firstDate },
  refreshed: { id: 'PRP-0423', label: 'Pending your decision' },
  multiple: { id: 'PRP-0421', label: 'Pending your decision', date: firstDate },
  older: { id: 'PRP-0417', label: 'Pending your decision', date: '2027-02-15' },
};

function setupProposal() {
  const proposal = proposalStates[state] ?? proposalStates.repeat;
  const isPreview = state === 'preview' || state === 'save-failed';
  const date = proposal.date ?? query.get('date') ?? firstDate;

  byId('proposal-state').textContent = proposal.label;
  byId('proposal-identity').textContent = isPreview
    ? 'Family Protection Plan · POL-NARIN-001'
    : 'Family Protection Plan · POL-NARIN-001 · ' + proposal.id;
  byId('proposal-date').textContent = dateLabel(date);
  byId('pending-actions').hidden = proposal.label !== 'Pending your decision';
  byId('replacement-actions').hidden = !isPreview;
  byId('replace-link').hidden =
    state === 'older' ||
    state === 'multiple' ||
    state === 'original' ||
    state === 'refreshed';
  if (state === 'saved') {
    byId('replace-link').hidden = true;
  }

  if (state === 'approved' || state === 'original') {
    byId('source-label').textContent = 'Original policy value';
    byId('source-link').hidden = true;
    byId('cost-difference').textContent = 'THB 1,080.00 less per year';
    byId('baseline-frequency').textContent = 'Monthly';
    byId('proposed-frequency').textContent = 'Annual';
    byId('baseline-premium').textContent = 'THB 1,215.00 per month';
    byId('proposed-premium').textContent = 'THB 13,500.00 per year';
    byId('baseline-total').textContent = 'THB 14,580.00';
    byId('proposed-total').textContent = 'THB 13,500.00';
    for (const label of document.querySelectorAll('[data-baseline-label]')) {
      label.textContent = 'Original policy';
    }
  }

  if (isPreview) {
    byId('proposal-back').textContent = '← Back to replacement request';
    byId('proposal-back').href =
      requestPage + '?state=replace&' + new URLSearchParams({ date });
    byId('confirm-replacement').href = proposalLink('saved', { date });
  }
  if (state === 'saved') {
    showOutcome(
      'Replacement saved',
      'PRP-0422 is ready for your decision.',
      'View replaced proposal PRP-0421',
      proposalLink('replaced', { replacementDate: date }),
    );
  }
  if (state === 'replaced') {
    showOutcome(
      'This proposal was replaced',
      'This comparison is available for reference.',
      'View replacement proposal PRP-0422',
      proposalLink('saved', {
        date: query.get('replacementDate') ?? '2027-03-01',
      }),
    );
  }
  if (state === 'stale') {
    showOutcome(
      'Review an updated proposal',
      'The quote inputs changed after you opened this proposal.',
      'Review refreshed proposal',
      proposalLink('refreshed'),
    );
  }
  if (state === 'save-failed') {
    showOutcome(
      'Replacement could not be saved',
      'You can retry. PRP-0421 is still available for decision.',
      'View pending proposal PRP-0421',
      proposalPage,
    );
  }
  if (state === 'older' || state === 'multiple') {
    showOutcome(
      'Multiple pending proposals',
      'Review the pending proposals before starting a replacement.',
      'View pending proposals',
      requestPage + '?state=multiple',
    );
  }
}

if (document.querySelector('[data-screen="request"]')) {
  const date = query.get('date');
  if (date) byId('effective-date').value = date;
  setupRequest();
} else {
  setupProposal();
}
