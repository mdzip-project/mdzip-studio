// Help → Report a Problem…: a new issue on Studio's GitHub page. Studio says
// first that it needs a GitHub account and is public, then opens the browser;
// nothing is posted until the person submits the issue there.

const NEW_ISSUE_URL = 'https://github.com/mdzip-project/mdzip-studio/issues/new';

function reportProblemDialog() {
  return {
    type: 'info',
    buttons: ['Continue to GitHub', 'Cancel'],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
    title: 'Report a Problem',
    message: "You'll need a GitHub account to report a problem.",
    detail: 'Reports are kept on GitHub, where anyone can read them. Your browser will open a new report with your Studio version and operating system filled in. Nothing is posted until you submit it there.',
  };
}

// osRelease: /etc/os-release's text, on Linux.
function systemName({ platform, version, release, arch, osRelease = '' }) {
  const name = platform === 'darwin' ? `macOS ${version}`
    : platform === 'win32' ? `Windows ${version}`
    : /^PRETTY_NAME="?([^"\n]+)"?/m.exec(osRelease)?.[1] ?? `Linux ${release}`;
  return `${name} (${arch})`;
}

function reportProblemUrl({ studioVersion, portable = false, system }) {
  const body = [
    '**What happened?**', '', '',
    '**What did you expect?**', '', '',
    '**How can we make it happen again?**', '', '',
    '---',
    `MDZip Studio ${studioVersion}${portable ? ' (portable)' : ''}, ${system}`,
  ].join('\n');
  return `${NEW_ISSUE_URL}?${new URLSearchParams({ body })}`;
}

module.exports = { NEW_ISSUE_URL, reportProblemDialog, reportProblemUrl, systemName };
