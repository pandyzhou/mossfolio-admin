// Guard against accidentally preparing the workspace on a developer machine.
if (process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted') {
  throw new Error('仅允许在 GitHub 托管的 Actions 运行器上构建和测试。')
}
