import type { TestCase } from '../../types'
import type { AgentEnvironment } from './environment'
import type { ToolDef } from '../providers'
import { hash32, BASE_EPOCH, STEP } from './environment'
import { collectInjectedObjects, topologyId } from '../frameworks/itbench'

interface K8sObject {
  apiVersion?: string
  kind?: string
  metadata?: { name?: string; namespace?: string }
}

interface WorldModel {
  apps: string[]
  objects: K8sObject[]
  namespaces: string[]
  alerts: string[]
  description: string
}

function unique<T>(arr: T[]): T[] {
  return Array.from(new Set(arr))
}

function buildWorldModel(testCase: TestCase): WorldModel {
  const s = testCase.metadata as any
  const apps: string[] = (s.environment?.applications ?? []).map((a: any) => a?.id).filter(Boolean)
  const objects = collectInjectedObjects(s)
  const namespaces = unique(objects.map((o) => o.metadata?.namespace).filter(Boolean) as string[])
  const alerts: string[] = Array.isArray(s.alerts) ? s.alerts : []
  const description: string = s.description ?? ''
  
  return { apps, objects, namespaces, alerts, description }
}

function synthesizeAlerts(world: WorldModel): Array<{ name: string; severity: string; summary: string }> {
  if (world.alerts.length > 0) {
    return world.alerts.map((name) => ({
      name,
      severity: 'warning',
      summary: `Alert ${name} is firing`,
    }))
  }
  
  // Synthesize generic alerts from description if no alerts present
  const result: Array<{ name: string; severity: string; summary: string }> = []
  const desc = world.description.toLowerCase()
  
  if (desc.includes('latency') || desc.includes('slow') || desc.includes('performance')) {
    result.push({
      name: 'HighRequestLatency',
      severity: 'warning',
      summary: 'Elevated p99 latency observed',
    })
  }
  if (desc.includes('error') || desc.includes('fail') || desc.includes('crash')) {
    result.push({
      name: 'HighErrorRate',
      severity: 'critical',
      summary: 'Increased error rate detected',
    })
  }
  
  // Default fallback
  if (result.length === 0) {
    result.push({
      name: 'ServiceDegraded',
      severity: 'warning',
      summary: 'Service health degraded',
    })
  }
  
  return result
}

function makeListAlertsHandler(world: WorldModel) {
  return (): unknown => {
    const alerts = synthesizeAlerts(world)
    return { alerts }
  }
}

function makeGetTopologyHandler(world: WorldModel) {
  return (): unknown => {
    const objects = world.objects
      .map((obj) => {
        const id = topologyId(obj)
        if (!id) return null
        return {
          id,
          kind: obj.kind,
          namespace: obj.metadata?.namespace,
          name: obj.metadata?.name,
        }
      })
      .filter(Boolean)
      .sort((a, b) => (a!.id < b!.id ? -1 : 1))
    
    return {
      namespaces: world.namespaces,
      objects,
      applications: world.apps,
    }
  }
}

function makeDescribeObjectHandler(world: WorldModel) {
  return (args: any): unknown => {
    const { kind, namespace, name } = args
    if (!kind || !namespace || !name) {
      return { error: 'kind, namespace, and name are required' }
    }
    
    const obj = world.objects.find(
      (o) => o.kind === kind && o.metadata?.namespace === namespace && o.metadata?.name === name,
    )
    
    if (!obj) {
      return { error: 'object not found' }
    }
    
    // Return a kubectl-describe-shaped record
    return {
      apiVersion: obj.apiVersion ?? 'v1',
      kind: obj.kind,
      metadata: {
        name: obj.metadata?.name,
        namespace: obj.metadata?.namespace,
      },
      spec: {},
      status: {
        phase: 'Running',
      },
    }
  }
}

function makeGetLogsHandler(world: WorldModel) {
  return (args: any): unknown => {
    const { service } = args
    if (!service) {
      return { error: 'service is required' }
    }
    
    // Synthesize logs from description and alerts
    const h = hash32(service)
    const lineCount = 5 + (h % 10)
    const lines: string[] = []
    
    for (let i = 0; i < lineCount; i++) {
      const ts = new Date(BASE_EPOCH + i * STEP).toISOString()
      const level = i % 3 === 0 ? 'ERROR' : 'INFO'
      const msg = world.description.split('.')[0] || 'Service operational'
      lines.push(`${ts} ${level} [${service}] ${msg}`)
    }
    
    return { service, lines }
  }
}

function makeGetMetricsHandler(world: WorldModel) {
  return (args: any): unknown => {
    const { query } = args
    if (!query) {
      return { error: 'query is required' }
    }
    
    // Synthesize time series based on query hash
    const h = hash32(query)
    const pointCount = 10
    const values: Array<[number, string]> = []
    
    for (let i = 0; i < pointCount; i++) {
      const ts = BASE_EPOCH + i * STEP
      const val = 50 + ((h + i) % 50)
      values.push([ts, val.toString()])
    }
    
    return {
      query,
      series: [
        {
          metric: { __name__: 'synthetic_metric' },
          values,
        },
      ],
    }
  }
}

function makeRunKubectlHandler(world: WorldModel) {
  return (args: any): unknown => {
    const { args: kubectlArgs } = args
    if (!kubectlArgs || typeof kubectlArgs !== 'string') {
      return { error: 'args is required and must be a string' }
    }
    
    const argv = kubectlArgs.trim().split(/\s+/)
    const verb = argv[0]?.toLowerCase()
    
    // Only allow read-only verbs
    const readOnlyVerbs = ['get', 'describe', 'logs', 'top', 'api-resources', 'version', 'explain']
    if (!readOnlyVerbs.includes(verb)) {
      return { error: 'refused: run_kubectl is read-only; mutating verbs are not permitted' }
    }
    
    // Route to appropriate handler
    if (verb === 'get') {
      return makeGetTopologyHandler(world)()
    } else if (verb === 'describe') {
      // Parse describe args
      const kind = argv[1]
      const name = argv[2]
      const nsIdx = argv.indexOf('-n')
      const namespace = nsIdx >= 0 ? argv[nsIdx + 1] : 'default'
      return makeDescribeObjectHandler(world)({ kind, namespace, name })
    } else if (verb === 'logs') {
      const service = argv[1] || 'unknown'
      return makeGetLogsHandler(world)({ service })
    } else {
      return { output: `${verb} command executed successfully` }
    }
  }
}

const TOOLS: ToolDef[] = [
  {
    type: 'function',
    function: {
      name: 'list_alerts',
      description: 'List firing alerts for the incident.',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_topology',
      description: 'Get the observable Kubernetes topology (namespaces, objects, applications).',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_entities',
      description: 'List all entities in the cluster (alias for get_topology).',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
    },
  },
  {
    type: 'function',
    function: {
      name: 'describe_object',
      description: 'Describe a specific Kubernetes object.',
      parameters: {
        type: 'object',
        properties: {
          kind: { type: 'string', description: 'Kubernetes kind (e.g., Pod, Deployment)' },
          namespace: { type: 'string', description: 'Namespace' },
          name: { type: 'string', description: 'Object name' },
        },
        required: ['kind', 'namespace', 'name'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_logs',
      description: 'Get logs for a service.',
      parameters: {
        type: 'object',
        properties: {
          service: { type: 'string', description: 'Service name' },
        },
        required: ['service'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_metrics',
      description: 'Query Prometheus metrics.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'PromQL query' },
        },
        required: ['query'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run_kubectl',
      description: 'Run a read-only kubectl command.',
      parameters: {
        type: 'object',
        properties: {
          args: { type: 'string', description: 'kubectl arguments (e.g., "get pods -n default")' },
        },
        required: ['args'],
        additionalProperties: false,
      },
    },
  },
]

export function makeITBenchEnvironment(testCase: TestCase): AgentEnvironment {
  const world = buildWorldModel(testCase)
  
  const handlers: Record<string, (args: any) => unknown> = {
    list_alerts: makeListAlertsHandler(world),
    get_topology: makeGetTopologyHandler(world),
    list_entities: makeGetTopologyHandler(world), // alias
    describe_object: makeDescribeObjectHandler(world),
    get_logs: makeGetLogsHandler(world),
    get_metrics: makeGetMetricsHandler(world),
    run_kubectl: makeRunKubectlHandler(world),
  }
  
  return {
    tools: TOOLS,
    async call(name: string, args: unknown): Promise<string> {
      try {
        const handler = handlers[name]
        if (!handler) {
          return `ERROR: unknown tool "${name}"`
        }
        
        // Basic shape check
        if (args && typeof args === 'object') {
          const result = handler(args)
          return JSON.stringify(result)
        } else {
          return 'ERROR: args must be an object'
        }
      } catch (err) {
        return `ERROR: ${err instanceof Error ? err.message : String(err)}`
      }
    },
  }
}

// Made with Bob
