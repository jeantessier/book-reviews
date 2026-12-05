# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A personal learning repo: the **same book-reviews app** (see requirements and
data model in `README.md`) implemented over and over in different stacks. Each
top-level folder is an independent project with its own toolchain, README, and
Docker Compose file — there is no shared build. Always `cd` into a project
before running anything, and read that project's `README.md` first; they hold
the setup steps and sample HTTPie calls for exercising the API.

| Folder | Stack | Storage |
|---|---|---|
| `rails_mysql` | Rails (REST + GraphQL), packwerk packages | MySQL |
| `rails_graphql_federation` | 6 Rails subgraphs + Node Apollo gateway | in-memory, rebuilt from Kafka |
| `node_graphql_federation` | 6 Node Apollo subgraphs + gateway (npm workspaces) | in-memory, rebuilt from Kafka |
| `node_mongo` | Express + Mongoose | MongoDB |
| `grails_mongo`, `grails_mysql`, `grails_neo4j` | Grails (`./gradlew bootRun`) | as named |
| `micronaut_neo4j` | Micronaut (`./gradlew run`) | Neo4j |
| `neo4j` | Cypher seed scripts only | Neo4j |
| `protobuf` | `book_reviews.proto` + codegen examples (Ruby/Java/Python) | — |

`node_graphql_federation/CLAUDE.md` has detailed guidance for that project.

The domain model is the same everywhere: **Book** (`name`, ordered `titles`
with links, `authors`, `publisher`, `years`; fields contain HTML markup),
**User** (`name`, unique `email`, encrypted password, roles), **Review**
(HTML `body`, optional `start`/`stop` dates, belongs to a book and a reviewer).
Admins (`ROLE_ADMIN`) manage books and any review; users edit only their own
reviews; anonymous users can read and search. Auth is JWT-based across stacks.

## Commands

Ruby projects (`rails_mysql`, each `rails_graphql_federation/<service>`) — these
match what CI runs (`.github/workflows/`):

```bash
bin/rspec                         # all tests
bin/rspec spec/models/book_spec.rb:12   # single test
bin/rubocop                       # lint (rubocop-rails-omakase + trailing commas on multiline)
bin/brakeman --no-pager           # security scan
bin/packwerk check                # rails_mysql only: package boundary checks
```

- `rails_mysql` tests need MySQL up (`docker compose up -d`, then `bin/rails db:setup`).
- `rails_graphql_federation` tests mock Kafka but still need it running
  (`docker compose up -d`) for Phobos to boot. `./rspec.sh [spec paths]` runs
  RSpec across all six services, skipping services where the given path doesn't
  exist. `./update.sh` / `./outdated.sh` bump/check gems and gateway npm deps.

`node_mongo`:

```bash
npm start                         # needs .env (copy .env.template: JWT_SECRET, MONGODB_URI)
npx jest app_api/models           # unit tests (npm test runs jest --watchAll)
docker compose up -d test_server && npm run cypress:run   # e2e
```

Repo-wide helpers: `./versions.sh` lists Ruby/Rails versions per project;
`./upgrade_ruby.sh` bumps `.ruby-version` everywhere (edit its FROM/TO
constants first) and runs `bundle update --all` in each Ruby project.

## Seed data pipeline

`data/Books_YYYY-MM-DD*.md` is the canonical real dataset: one file per review,
with `key: value` header lines (`name`, `title: [text](link)`, `author`,
`publisher`, `year`, `start`, `stop`, ...) followed by the review body. Each
project has a Perl script named `Books_<project>.pl` that reads `../data`
(via shared helpers `data/wiki_json.pl` / `data/wiki_sql.pl`) and emits a
loader for its own store, piped straight in, e.g.:

```bash
./Books_rails_mysql.pl | mysql -u root
./Books_mongo.pl | mongosh node_mongo_book_reviews
./Books_rails_graphql_federation.pl | bash     # emits HTTPie GraphQL mutations against the gateway
```

When changing the data format, update the shared Perl helpers and every
`Books_*.pl` consumer. Separately, each project's `seed.sh` / `db/seeds.rb`
loads a small fixed Tolkien-themed sample set.

## GraphQL federation architecture (Rails and Node variants)

Both federation projects share one design; the Node one is documented in
depth in its own CLAUDE.md, and the Rails one mirrors it:

- Subgraphs `books`, `reviews`, `users`, `search`, `signatures`, `jwts`, composed
  by a Node Apollo gateway on `:3000`. Rails subgraphs listen on 3001–3006
  (books, reviews, users, search, signatures, jwts, set in each `config/puma.rb`).
- No database: each service holds entities in an in-memory repository
  (`app/repositories/*_repository.rb` in Rails) rebuilt by replaying Kafka topics
  `book-reviews.<entity>` from the beginning on boot. Resetting Kafka
  (`reset_kafka.sh`, also needed on fresh installs to create topics) wipes all state.
- Mutations don't touch the repository: they check `context[:current_user]`
  roles in `ready?`, publish a `{type: "bookAdded"|"bookUpdated"|"bookRemoved", ...}`
  message with `current_user`/`request_id` headers, and the service's own Phobos
  consumer (`app/consumers/`) applies it to the repository.
- Every subgraph verifies JWTs itself with a shared `JWT_SECRET`; `jwts` issues them.
- `extract_schema.sh` (needs Apollo `rover`) regenerates the composed schema;
  each Rails service keeps its SDL in `subgraph.graphql`.

## `rails_mysql` structure

Domain code lives in packwerk packages under `packages/` (`books`, `jwt`,
`reviews`, `search`, `users`), each with its own `controllers/`, `graphql/`,
`models/`, and `package.yml`; `app/` holds only the shared root. The app exposes
both REST (`/books` with nested `authors`/`titles`/`years`/`reviews`,
`/reviews`, `/users`; users via Devise) and `/graphql` (GraphiQL at `/graphiql`
in development). The README's `/user_token` login example is stale: no such
route exists in `config/routes.rb`. Respect declared package dependencies when adding cross-package
references.

## Gotchas

- Node projects declare dependencies as `"*"`, so `npm install`/`npm update`
  always pull the latest versions; dependency bumps are routine commits.
- Untracked `*.json` / `*.log` / `dependencies.rb` files inside project folders
  are local scratch output, not fixtures.
