# Personal Finance Manager

Application source snapshot copied from Pabbly Studio, deployed version 9.

Live application: https://personal-finance-manager-web-e22a.pabbly.app

## Features
- Statement import and transaction review
- Merchant recognition and automatic merchant registration
- Transaction category and income/expense classification
- Income, expenses, accounts, cards, loans, budgets and savings goals
- Financial dashboard, reports and AI financial assistant

## Source layout
- src/app/controllers: application request handlers
- src/app/models: ledger, statement import, merchant and AI models
- src/app/migrations: database changes
- src/app/views: application pages and components
- public and tailwind: app-owned styling, JavaScript and theme

## Pabbly Studio runtime
This repository contains the application's own source files and custom front-end assets. The Pabbly Studio shared runtime and platform-managed files (database driver, router, security layer, server bootstrap, generated design-system assets and bundled fonts) are intentionally not copied. Pabbly Studio supplies those components when it builds and runs the hosted app.

This is a source backup of the app-specific layer, not a standalone deployment package. Running it outside Pabbly requires an equivalent runtime and its dependencies.

## Configuration reference
No live secrets, .env file, database, financial records, or uploaded bank statements are included.
The hosted app requires APP_SECRET to be at least 16 characters. OPENAI_API_KEY is optional. Set real values only in a secure environment or secrets manager.

## Snapshot
- Pabbly Studio deployed version: 9
- Git branch: main
- Version 10's merchant-directory cleanup was held for owner approval and is not included.
