import * as AWS from '@alchemy.run/aws'
import * as Cloudflare from '@alchemy.run/cloudflare'
import * as Alchemy from 'alchemy'
import * as Config from 'effect/Config'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'

const REGION = 'us-east-2'
const PLATFORM = 'linux/arm64'

export default Alchemy.Stack(
  'github-login-egress',
  {
    providers: Layer.mergeAll(AWS.providers(), Cloudflare.providers()),
    state: Cloudflare.state(),
  },
  Effect.gen(function* () {
    const desiredCount = yield* Config.Int('DESIRED_COUNT').pipe(Config.withDefault(1))

    const tunnel = yield* Cloudflare.Tunnel.Tunnel('Tunnel')
    const vpcService = yield* Cloudflare.VpcService.VpcService('VpcService', {
      name: 'github-login-egress',
      httpPort: 8080,
      host: {hostname: 'localhost', resolverNetwork: {tunnelId: tunnel.tunnelId}},
    })

    const tunnelToken = yield* AWS.SSM.Parameter('TunnelToken', {
      type: 'SecureString',
      value: tunnel.token,
    })
    const logs = yield* AWS.Logs.LogGroup('Logs', {retention: '30 days'})
    const executionRole = yield* AWS.IAM.Role('ExecutionRole', {
      assumeRolePolicyDocument: {
        Version: '2012-10-17',
        Statement: [
          {
            Effect: 'Allow',
            Principal: {Service: 'ecs-tasks.amazonaws.com'},
            Action: ['sts:AssumeRole'],
          },
        ],
      },
      managedPolicyArns: ['arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy'],
      inlinePolicies: {
        'read-secrets': {
          Version: '2012-10-17',
          Statement: [
            {
              Effect: 'Allow',
              Action: ['ssm:GetParameters'],
              Resource: [tunnelToken.parameterArn],
            },
          ],
        },
      },
    })

    const proxyImage = yield* AWS.ECR.Image('ProxyImage', {context: '.', platform: PLATFORM})
    // A copy in ECR, so that a task can start when Docker Hub is down or limits the pull.
    const cloudflaredImage = yield* AWS.ECR.Image('CloudflaredImage', {
      context: './cloudflared',
      platform: PLATFORM,
    })
    const logConfiguration = {
      logDriver: 'awslogs',
      options: {
        'awslogs-group': logs.logGroupName,
        'awslogs-region': REGION,
        'awslogs-stream-prefix': 'ecs',
      },
    }
    const task = yield* AWS.ECS.TaskDefinition('Task', {
      cpu: 256,
      memory: 512,
      runtimePlatform: {cpuArchitecture: 'ARM64', operatingSystemFamily: 'LINUX'},
      executionRoleArn: executionRole.roleArn,
      containerDefinitions: [
        {
          name: 'proxy',
          image: proxyImage.imageUri,
          essential: true,
          healthCheck: {
            command: [
              'CMD',
              'bun',
              '-e',
              "process.exit((await fetch('http://127.0.0.1:8080/healthz')).ok ? 0 : 1)",
            ],
            interval: 10,
            timeout: 5,
            retries: 3,
            startPeriod: 30,
          },
          logConfiguration,
        },
        {
          name: 'cloudflared',
          image: cloudflaredImage.imageUri,
          essential: true,
          // A VPC Service works only over QUIC. By default, cloudflared can fall back to HTTP/2.
          command: ['tunnel', '--protocol', 'quic', 'run'],
          secrets: [{name: 'TUNNEL_TOKEN', valueFrom: tunnelToken.parameterArn}],
          // ECS stops containers in reverse order, so the proxy can finish the last requests.
          dependsOn: [{containerName: 'proxy', condition: 'HEALTHY'}],
          logConfiguration,
        },
      ],
    })

    const vpc = AWS.EC2.Vpc.lookup({isDefault: true})
    const securityGroup = yield* AWS.EC2.SecurityGroup('SecurityGroup', {
      vpcId: vpc.vpcId,
      description: 'No inbound rule, because cloudflared connects out',
      // No rule for DNS, because security groups do not filter traffic to Amazon DNS.
      egress: [
        {ipProtocol: 'tcp', fromPort: 443, toPort: 443, cidrIpv4: '0.0.0.0/0'},
        {ipProtocol: 'udp', fromPort: 7844, toPort: 7844, cidrIpv4: '0.0.0.0/0'},
      ],
    })
    const cluster = yield* AWS.ECS.Cluster('Cluster')
    const service = yield* AWS.ECS.Service('Service', {
      cluster: cluster.clusterArn,
      task,
      desiredCount,
      securityGroups: [securityGroup.groupId],
      assignPublicIp: true,
      deploymentConfiguration: {
        deploymentCircuitBreaker: {enable: true, rollback: true},
        minimumHealthyPercent: 100,
        maximumPercent: 200,
      },
    })

    return {
      vpcServiceId: vpcService.serviceId,
      logGroupName: logs.logGroupName,
      clusterArn: cluster.clusterArn,
      serviceName: service.serviceName,
    }
  }),
)
