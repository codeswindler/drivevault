// Jenkins equivalent of the GitHub Actions gates (.github/workflows/ci.yml and security.yml),
// for teams on Jenkins. Needs an agent with Docker; every tool runs in a pinned container so
// the agent needs nothing else installed. Credentials: an optional "sonar-token" secret text.
pipeline {
  agent { label 'docker' }
  options {
    timestamps()
    timeout(time: 60, unit: 'MINUTES')
    buildDiscarder(logRotator(numToKeepStr: '30'))
    disableConcurrentBuilds(abortPrevious: true)
  }
  environment {
    TRIVY_IMAGE    = 'aquasec/trivy:0.77.0'   // released after the March 2026 compromise was cleaned up; bump deliberately
    GITLEAKS_IMAGE = 'ghcr.io/gitleaks/gitleaks:v8.30.1'
    TF_IMAGE       = 'hashicorp/terraform:1.17.3'
    HELM_IMAGE     = 'alpine/helm:3'
  }
  stages {
    stage('Secret scan') {
      steps {
        sh 'docker run --rm -v "$PWD:/repo" $GITLEAKS_IMAGE git /repo --config /repo/.gitleaks.toml --redact'
      }
    }

    stage('Build and test') {
      parallel {
        stage('Node: typecheck, unit tests, build') {
          agent { docker { image 'node:24-bookworm-slim'; reuseNode true } }
          steps {
            sh 'corepack enable && pnpm install --frozen-lockfile'
            sh 'pnpm run typecheck && pnpm run test && pnpm run build'
          }
        }
        stage('Java: tests, architecture, coverage gate') {
          steps {
            dir('services/collections-notification-service') {
              // Testcontainers needs the Docker socket for the RabbitMQ/PostgreSQL integration tests.
              sh '''docker run --rm -v "$PWD:/src" -w /src -v /var/run/docker.sock:/var/run/docker.sock \
                    -e TESTCONTAINERS_HOST_OVERRIDE=host.docker.internal --add-host host.docker.internal:host-gateway \
                    eclipse-temurin:21-jdk sh ./mvnw -B verify'''
            }
          }
          post {
            always {
              junit allowEmptyResults: true, testResults: 'services/collections-notification-service/target/surefire-reports/*.xml'
              archiveArtifacts allowEmptyArchive: true, artifacts: 'services/collections-notification-service/target/site/jacoco/**'
            }
          }
        }
        stage('Infrastructure as code') {
          steps {
            sh 'docker run --rm -v "$PWD/deploy/helm:/charts" -w /charts $HELM_IMAGE lint drivevault'
            dir('infra/terraform/aws') {
              sh '''docker run --rm -v "$PWD:/w" -w /w $TF_IMAGE fmt -check -recursive
                    docker run --rm -v "$PWD:/w" -w /w $TF_IMAGE init -backend=false -input=false
                    docker run --rm -v "$PWD:/w" -w /w $TF_IMAGE validate
                    docker run --rm -v "$PWD:/w" -w /w $TF_IMAGE test'''
            }
          }
        }
      }
    }

    stage('Dependency and misconfiguration scan') {
      steps {
        sh 'docker run --rm -v "$PWD:/src" $TRIVY_IMAGE fs --scanners vuln --severity CRITICAL --ignore-unfixed --exit-code 1 /src'
        sh 'docker run --rm -v "$PWD:/src" $TRIVY_IMAGE fs --scanners misconfig --severity HIGH,CRITICAL /src'
      }
    }

    stage('Images') {
      steps {
        sh '''
          docker build -f artifacts/api-server/Dockerfile -t drivevault/api:$GIT_COMMIT .
          docker build -f artifacts/logbook-portal/Dockerfile -t drivevault/portal:$GIT_COMMIT .
          docker build -t drivevault/notification-service:$GIT_COMMIT services/collections-notification-service
        '''
        script {
          for (img in ['api', 'portal', 'notification-service']) {
            def user = sh(returnStdout: true, script: "docker inspect -f '{{.Config.User}}' drivevault/${img}:${env.GIT_COMMIT}").trim()
            if (!(user ==~ /^[0-9]+(:[0-9]+)?$/) || user.startsWith('0')) { error("drivevault/${img} must run as a numeric non-root user (got '${user}')") }
            sh "docker run --rm -v /var/run/docker.sock:/var/run/docker.sock ${env.TRIVY_IMAGE} image --severity CRITICAL --ignore-unfixed --exit-code 1 drivevault/${img}:${env.GIT_COMMIT}"
          }
        }
      }
    }

    stage('SonarQube quality gate') {
      when { expression { return env.SONAR_ENABLED == 'true' } }
      steps {
        withCredentials([string(credentialsId: 'sonar-token', variable: 'SONAR_TOKEN')]) {
          sh 'docker run --rm -e SONAR_TOKEN -v "$PWD:/usr/src" sonarsource/sonar-scanner-cli -Dsonar.qualitygate.wait=true'
        }
      }
    }
  }
  post {
    always { cleanWs() }
  }
}
