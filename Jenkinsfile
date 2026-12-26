// Declarative pipeline – port of the Selenium/Maven Jenkinsfile.
// Requires the NodeJS plugin with an installation named "Node-20" and Jenkins credentials with the ids used below.
pipeline {
  agent any

  tools { nodejs 'Node-20' }

  parameters {
    choice(name: 'TEST_SUITE', choices: ['@smoke', '@regression', '@login', '@campaign', '@templates', '@webhook', '@livechat', '@moengage'], description: 'Tag to run')
    choice(name: 'ENV', choices: ['production', 'staging'], description: 'Target environment')
    choice(name: 'BROWSER', choices: ['chrome', 'firefox', 'edge', 'all'], description: 'Browser project(s)')
    string(name: 'WORKERS', defaultValue: '4', description: 'Parallel workers')
    booleanParam(name: 'SLACK_NOTIFICATION_ENABLED', defaultValue: false, description: 'Send Slack summary notification')
  }

  environment {
    CI = 'true'
    ENV = "${params.ENV}"
    BROWSER = "${params.BROWSER}"
    WORKERS = "${params.WORKERS}"
    SLACK_NOTIFICATION_ENABLED = "${params.SLACK_NOTIFICATION_ENABLED}"
    CHAT360_ATAC_EMAIL = credentials('chat360-email')
    CHAT360_ATAC_PASSWORD = credentials('chat360-password')
    PRODUCTION_CHAT360_SUPERADMIN_EMAIL = credentials('chat360-prod-superadmin-email')
    PRODUCTION_CHAT360_SUPERADMIN_PASSWORD = credentials('chat360-prod-superadmin-password')
    STAGING_CHAT360_SUPERADMIN_EMAIL = credentials('chat360-staging-superadmin-email')
    STAGING_CHAT360_SUPERADMIN_PASSWORD = credentials('chat360-staging-superadmin-password')
    SLACK_WEBHOOK_URL = credentials('slack-webhook')
  }

  options { timestamps(); timeout(time: 3, unit: 'HOURS') }

  stages {
    stage('Install') {
      steps {
        sh 'npm ci --omit=optional'
        sh 'npm run install:browsers:ci'
      }
    }
    stage('Test') {
      steps {
        sh "npx playwright test --grep '${params.TEST_SUITE}' --grep-invert '@utility|@whatsapp|@manual'"
      }
    }
  }

  post {
    always {
      junit allowEmptyResults: true, testResults: 'test-results/junit.xml'
      publishHTML(target: [reportDir: 'playwright-report', reportFiles: 'index.html', reportName: 'Playwright Report', keepAll: true, alwaysLinkToLastBuild: true, allowMissing: true])
      archiveArtifacts artifacts: 'playwright-report/**, test-results/**, logs/**, test-output/**', allowEmptyArchive: true
    }
  }
}
