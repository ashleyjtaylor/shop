// CDK and local-bus load this without starting the app, so keep it free of
// dependencies and side effects.

export type AppName =
  'api' | 'orders' | 'inventory' | 'payments' | 'catalog' | 'notifications'

export interface SubscriptionsInput {
  /** The app these subscriptions belong to. */
  app: AppName
  /** The events this app consumes, grouped by the app that publishes them. */
  events?: Partial<Record<AppName, readonly string[]>>
  /** The commands this app accepts. */
  commands?: readonly string[]
}

/** Matches `source` and `detail-type` on an EventBridge event. */
export interface EventPattern {
  source: `shop.${AppName}`
  type: string
}

export interface Subscriptions {
  app: AppName
  events: EventPattern[]
  commands: string[]
}

const MESSAGE_NAME = /^[A-Z][A-Za-z0-9]*$/

export function defineSubscriptions({
  app,
  events = {},
  commands = [],
}: SubscriptionsInput): Subscriptions {
  const patterns = Object.entries(events).flatMap(([publisher, types]) => {
    checkNames(`${app} events from ${publisher}`, types)

    return types.map((type) => ({
      source: `shop.${publisher as AppName}` as const,
      type,
    }))
  })

  checkNames(`${app} commands`, commands)

  return { app, events: patterns, commands: [...commands] }
}

function checkNames(label: string, names: readonly string[]): void {
  const seen = new Set<string>()

  for (const name of names) {
    if (!MESSAGE_NAME.test(name)) {
      throw new Error(`${label}: '${name}' must look like 'OrderPlaced'`)
    }

    if (seen.has(name)) {
      throw new Error(`${label}: '${name}' is listed twice`)
    }

    seen.add(name)
  }
}
