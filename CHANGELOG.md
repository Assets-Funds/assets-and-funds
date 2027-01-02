# Changelog

## [v0.10.2] - 2027-01-02

### Bug fixes

- **tests:** make the year-to-date test independent of the current date

## [v0.10.1] - 2026-12-31

### Documentation

- **simulation:** explain the method, coverage and limits
- **simulation:** describe the current simulation screen
- **simulation:** state that savings goals are only checked

### Tests

- **simulation:** cover the journey from booked movements to projection
- **simulation:** check every horizon and goal with fixed seeds
- **simulation:** run the profile to projection journey in a browser
- **simulation:** check payer aliasing with partial api copies
- **simulation:** check that the assumptions reach the second run
- **simulation:** check that the arrows read the projection chart
- **simulation:** widen the privacy check to axis labels and goals
- **simulation:** stop the servers when the terminal closes

### Chores

- **mock:** share the app launcher between browser scripts
- **pages:** run the journey when the backend changes

## [v0.10.0] - 2026-12-30

### Features

- **simulation:** return the projected wealth in today's euros
- **simulation:** return the age at the start of the projection
- **simulation:** lead the result with three labelled scenarios
- **simulation:** draw the range of projected wealth over time
- **simulation:** list the projection year by year
- **simulation:** compare the goal with the baseline
- **simulation:** explain the assumptions, the gaps and how to recover
- **mock:** show a simulation result in the published mock

### Bug fixes

- **simulation:** wrap the table captions on narrow screens
- **simulation:** keep the today label readable over the lines
- **mock:** simulate the goal the mock figures belong to
- **simulation:** keep the first choice of how the home amount is read
- **simulation:** match the today label halo to the page background
- **simulation:** date the final figures with the month they end in
- **simulation:** say the figures leave the goal purchase out
- **simulation:** suggest ways out that reach the price histories
- **simulation:** name the goal amount after what was typed

## [v0.9.1] - 2026-12-30

### Bug fixes

- **simulation:** drop the rejected goal fields when the goal type changes
- **simulation:** keep the result current when only hidden fields change

## [v0.9.0] - 2026-12-30

### Features

- **simulation:** read the projection form
- **simulation:** add the route that runs a projection
- **simulation:** add the assumptions and goal form
- **simulation:** add the simulation page
- **navigation:** add simulation to the menus

### Bug fixes

- **simulation:** show the result date in the local time zone

## [v0.8.0] - 2026-12-30

### Features

- **profile:** read and write the profile from the api client
- **profile:** validate the profile forms on the server
- **profile:** show the financial estimates and their evidence
- **profile:** edit age, residence and deduction rate
- **profile:** correct and restore income, expenses and loans

### Bug fixes

- **profile:** keep the detected name when a candidate is first saved
- **profile:** stop saying deductions were applied to the estimate
- **profile:** render the page once after saving or restoring

### Style

- **profile:** explain the locked editing once per section

## [v0.7.0] - 2026-12-29

### Features

- **simulation:** stop a projection at its deadline
- **simulation:** project the wealth of the signed-in user
- **simulation:** expose projections through the api
- **simulation:** add projections to the mock and http clients
- **simulation:** cache and rate limit the history downloads

### Bug fixes

- **simulation:** keep the compute slot until the thread ends
- **simulation:** keep amounts out of result validation errors
- **simulation:** report missing rates when the ecb does not answer
- **simulation:** give no uncovered share when the weights are unknown
- **simulation:** document the ranges of the yearly rates

## [v0.6.0] - 2026-12-29

### Features

- **simulation:** define the financial goal input
- **simulation:** evaluate one financial goal over the baseline paths

### Tests

- **simulation:** cover goal draws, median shortfall, overdraft and deficits

### Chores

- **simulation:** share the monthly step between simulated paths

## [v0.5.0] - 2026-12-29

### Features

- **simulation:** run reproducible monte carlo wealth projections

### Documentation

- **simulation:** explain the currency mix of the positive cash

### Tests

- **simulation:** pin sampled percentiles and past shortfalls
- **simulation:** check why each invalid argument is rejected

### Chores

- **simulation:** measure convergence and runtime at 40 years

## [v0.4.0] - 2026-12-29

### Features

- **simulation:** amortize loans month by month
- **simulation:** project the monthly cash flow
- **simulation:** settle surpluses and deficits

### Bug fixes

- **simulation:** report unknown other spending
- **simulation:** flag income missing an exchange rate
- **simulation:** stop charging repaid loans
- **simulation:** flag unknown end dates of loans that cannot be amortized
- **simulation:** pay the rounding residue with the last instalment

### Documentation

- **simulation:** explain how an old loan balance is brought up to date

### Chores

- **simulation:** reuse the month index helpers

## [v0.3.2] - 2026-12-28

### Documentation

- **agents:** remove the deleted cursor copy of the build skill

## [v0.3.1] - 2026-12-28

### Documentation

- **skills:** align test guidance with pre-commit hooks

### Chores

- **pre-commit:** remove test hooks to speed up commits

## [v0.3.0] - 2026-12-28

### Features

- **prices:** read the adjusted daily history
- **fx:** read the rate history of a currency
- **simulation:** align monthly returns in euros
- **simulation:** build the reconciled starting portfolio
- **simulation:** report coverage and require explicit proxies

### Bug fixes

- **simulation:** block the same provider read through two channels
- **valuation:** ignore empty items in currencies without a rate
- **prices:** reject a price history without a currency
- **simulation:** split the database read from the downloads

## [v0.2.2] - 2026-12-28

### Bug fixes

- Count each payment once in expense estimates (#161)

## [v0.2.1] - 2026-12-27

### Chores

- **cursor:** remove build skill copy (#162)

## [v0.2.0] - 2026-12-27

### Features

- **profile:** reconcile eligible spending
- **profile:** propose recurring expenses
- **profile:** store expense treatment and loan terms
- **profile:** refresh expense suggestions
- **profile:** serve the expense breakdown

### Bug fixes

- **profile:** join file history with the named copies of an expense
- **profile:** keep card purchases that only match an amount
- **profile:** reconcile card settlements that net their refunds

### Chores

- **profile:** share the movement matching helpers

## [v0.1.1] - 2026-12-27

### Style

- **skills:** wrap a long line of the pr review skill

### Chores

- **skills:** delegate the pr review to the shared agents
- **skills:** report the pr review findings as a table

## [v0.1.0] - 2026-12-27

### Features

- **telemetry:** add structured log line format
- **schemas:** add money, source and pagination models
- **api:** add read-only routes for every screen
- **models:** add core tables and initial migration
- **secrets:** encrypt credentials at rest
- **cli:** add connection commands
- **adapters:** add registry and read allowlist
- **trading212:** read cash and positions
- **reference:** load ecb exchange rates
- **sync:** create daily snapshot with catch-up
- **api:** serve summary and positions from snapshots
- **cli:** add sync command
- **import:** add idempotent file pipeline
- **cli:** add manual position entry
- **import:** accept positions by market value and gain
- **reference:** load daily prices by isin
- **psd2:** add consent flow
- **psd2:** read balances through bank consent
- **movements:** normalize and deduplicate bank movements
- **ui:** add shadcn base components
- **format:** add locale-aware money, percent and date formatting
- **api:** generate client and zod schemas from openapi.json
- **i18n:** add next-intl with spanish and english messages
- **mocks:** add coherent portfolio fixtures behind the api client
- **finance:** add amount and delta components
- **portfolio:** add positions and cash accounts with psd2 stale-balance warning
- **mocks:** apply filters, search and sort in the mock client
- **portfolio:** add url filters, class tabs, search and sorting
- **privacy-mode:** hide amounts and quantities from the server render
- **layout:** add sidebar, topbar and privacy, language and theme buttons
- **notifications:** derive alerts from connection state
- **mocks:** add summary and notification fixtures
- **notifications:** add connection and data alerts panel
- **overview:** add key figures, allocation and providers status
- **api:** add http client with typed errors and api mode
- **api:** show typed error states and a mock down scenario
- **api:** read movements, orders, withholdings and realized gains
- **operations:** add url query parsing and date formatting
- **operations:** add orders, movements, withholdings and gains screen
- **api:** read documents
- **documents:** add documents screen with kind and provider filters
- **search:** add grouped search page and command k dialog
- **psd2:** show one global warning for PSD2 balances
- **providers:** show provider logo or monogram linking to its website
- **cash:** set mock remuneration per cash account and hide a repeated nominal rate
- **portfolio:** add type column and filter and weights by class and kind
- **portfolio:** sort every column of the positions and cash tables
- **summary:** show asset allocation as a donut plot with legend
- **providers:** ship provider logos on one 3:1 canvas
- **summary:** show asset classes as a pie and a nested pie of variable and fixed income by type
- **layout:** make the sidebar collapsible with a smooth transition
- **psd2:** link the notice to a help page on PSD2 balances
- **providers:** use the supplied svg logos with light and dark variants
- **providers:** show square icons and cap logo height at 1.5 times the text
- **psd2:** shorten the notice and add an arrow to its link
- **filters:** replace native selects with a themed dropdown, add search hint and clear-filters icon
- **portfolio:** show only the weight relative to the product type
- **summary:** count cash as fixed income and use the brand blue in the pie charts
- **portfolio:** group positions by product type with subtotals
- **layout:** animate the sidebar toggle and shrink the wide bbva logo
- **layout:** add transitions to the theme and privacy mode switches
- **search:** add a placeholder and a smaller label to the search dialog
- **portfolio:** add product type icons and more spacing to the positions table
- **privacy:** keep the currency symbol on masked amounts
- **portfolio:** split cash into interest-bearing accounts and plain balances
- **layout:** collapse the navigation into a dropdown menu on narrow screens
- **layout:** show the a&f mark in the header when the sidebar is hidden
- **layout:** move the menu left of the mark and group preferences in a settings menu
- **portfolio:** show a company logo and a yahoo finance link next to each stock
- **layout:** shorten the settings labels and drop the type column from positions
- **portfolio:** emphasise the value column and ring the notifications bell
- **portfolio:** merge manual and psd2 cash accounts and add a retentions column
- **portfolio:** paginate positions and cash accounts and fill in known interest rates
- **portfolio:** stack the unrealised gain, show weight as a plain percentage and let the psd2 notice be dismissed
- **portfolio:** show the missing sri note as a hover tooltip
- **portfolio:** show the data method and move the date to a hover tooltip
- **portfolio:** add a product type pie above positions and a summary strip to cash accounts
- **portfolio:** make the product type pie interactive with a detail panel and a clearer legend
- **portfolio:** drop the quantity and price columns from the positions table
- **layout:** add a footer with the copyright line and github and linkedin links
- **layout:** keep the header and sidebar fixed on scroll and narrow the settings menu
- **layout:** add an icon to each main navigation link
- **portfolio:** add instrument, provider and gain filters to the positions headers and rename the gain column
- **portfolio:** move quantity, price and data source into an expandable details row and spell provider brands correctly
- **portfolio:** show the total accumulated value and a filter notice in the positions summary
- **portfolio:** switch between all, equity, etfs, stocks, funds and other from one selector
- **portfolio:** show the selector as a dropdown on mobile, hide duplicate classes and tell amount from share in the pie detail
- **portfolio:** add a copy button next to every isin
- **overview:** use the interactive pie and the portfolio naming for both charts
- **portfolio:** show the balance-weighted average return of the interest-bearing cash
- **portfolio:** name each cash account after its provider
- **legal:** add contact and terms and conditions pages linked from the footer
- **portfolio:** align each group subtotal under the value column and add its return
- **legal:** add a mailto contact form and demote the social links on the contact page
- **layout:** remember in a cookie that the psd2 notice was closed
- **portfolio:** drop the no sri icon and show its note after hovering a fund for a second
- **portfolio:** order position columns by importance
- **portfolio:** show the provider logo on each row instead of a provider column
- **portfolio:** order cash columns by importance and move retentions and data date to details
- **portfolio:** move the weight column of positions into the details row
- **portfolio:** highlight the cash group subtotal under the balance column
- **portfolio:** add links to jump to the breakdown, positions and cash sections
- **layout:** list the portfolio sections under its link in the navigation
- **overview:** show providers as tiles with value, weight bar and status
- **backend:** scope every screen to the Better Auth session user
- **frontend:** add Better Auth sign-in, sign-up, sign-out and route protection
- **dev:** create the Better Auth variables in .env.local before the frontend starts
- **frontend:** use the shadcn login-04 layout for sign-in and sign-up
- **chart:** add pure helpers for the performance chart
- **mocks:** add a deterministic daily performance series
- **overview:** add the animated performance chart
- **auth:** play the sample performance animation on sign-in and sign-up
- **auth:** use round sample values and a slower draw on the sign-in animation
- **profile:** add the user menu and a profile page with account closing
- **auth:** animate the sample from 83.629 to 185.371 euros with random falls
- **overview:** remove the performance animation from the summary page
- **overview:** restore the performance chart on the summary page without animation
- **theme:** follow a schedule by default, dark from 20:00 to 08:00 UTC
- **psd2:** register myinvestor as a psd2 provider
- **myinvestor:** read cash and positions through the private api
- **myinvestor:** add a refresh command that stores the web token
- **connections:** add an endpoint to store a fresh web token
- **connections:** add a dialog to renew the MyInvestor token
- **history:** add helpers to rebuild a past net-worth series
- **history:** add a script and a command to backfill month-end snapshots
- **overview:** draw the net-worth chart from the history endpoint
- **auth:** adopt the login-02 layout with a tagline and a feature carousel
- **summary:** take myinvestor gain from its own figures, transfers included
- **privacy:** show squares plus the currency instead of dots in privacy mode
- **prices:** serve the price history of an instrument by range
- **cartera:** show a copyable iban on cash accounts, last four only in privacy mode
- **layout:** show the app name in the navbar instead of the sidebar
- **cartera:** read account ibans from encrypted server env and fetch them on demand
- **myinvestor:** download and store the morningstar x-ray
- **api:** add the instrument price history to the client and the mocks
- **charts:** add the sma chart, live figure and chart tokens
- **cartera:** show the price history chart in the details of a position
- **myinvestor:** download the yearly tax reports
- **auth:** link privacy policy, terms and contact from the sign-in page
- **myinvestor:** download the costs and mifid reports
- **documents:** show the costs and mifid reports in the documents screen
- **myinvestor:** read the fund orders
- **myinvestor:** read the share and etf orders
- **orders:** store provider orders and serve them in /orders
- **connections:** record since when a connection has its status
- **movements:** classify the kind of a movement from its concept
- **connections:** add status_since to the client and the mocks
- **operations:** distinguish buy from sell and add provider logo, warning icon and search placeholder
- **operations:** show the provider logo in movements, withholdings and gains
- **operations:** move order quantity, price and fees into an expandable detail
- **operations:** paginate every tab by 15 and lay out the order detail as a grid
- **branding:** add logo to the header and sign-in and use it as favicon
- **gains:** compute fifo realized gains from the stored orders
- **myinvestor:** take the cost of each fund from its added values
- **auth:** show the expected format as placeholders in the login fields
- **layout:** move the app title from the header into the menu
- **layout:** animate the menu icons on hover and focus
- **layout:** show a squares spinner and a page skeleton while pages load
- **portfolio:** show a skeleton while the price history loads
- **overview:** place performance points by date with axes and a smooth line
- **layout:** show the mobile navigation as a bottom bar with four tabs
- **operations:** show orders as cards with a details toggle on mobile
- **operations:** show movements, withholdings and gains as cards on mobile
- **operations:** add sort links above the movement cards on mobile
- **connections:** accept the token with or without bearer and show only its first characters
- **myinvestor:** read the cash account remuneration
- **ui:** clarify copy and data states
- **ui:** polish titles, error pages, filters and charts
- **backup:** add encrypted daily backup
- **mock:** simulate the current app with fictitious data
- **connections:** close the token dialog and report the result with a toast
- **auth:** highlight the app name and animate the sign-in backdrop
- **search:** show the psd2 notice and no-data amounts in results
- **portfolio:** show no data for amounts of troubled providers
- **mock:** add a theme selector and show the psd2 notice per page
- **myinvestor:** import cash account movements
- **portfolio:** link myinvestor stock and etf searches
- Name PSD2 accounts and flag possible balance differences (#102)
- **xray:** calculate portfolio exposures and coverage
- **mock:** generate the mock from the frontend
- **profile:** store private inputs and manual overrides
- **profile:** expose the private profile settings
- **profile:** estimate pay and other income from movements
- **profile:** store the income suggestions
- **profile:** expose the evidence behind the income estimates
- **ci:** tag and record every change merged into main

### Bug fixes

- **precommit:** point mypy hook at the backend config
- **deps:** ship httpx as a runtime dependency
- **sync:** log why a read failed
- **sync:** skip file connections in the daily cycle
- **cli:** mark manual entries as read
- **psd2:** show the provider's error code
- **portfolio:** use the sort fields the positions endpoint accepts
- **accounts:** round balances to cents and filter by q
- **search:** use the backend q filter for accounts
- **providers:** show only the logo when there is one
- **ui:** match the input text size to its label on narrow screens
- **portfolio:** keep the instrument link on the same line as its name
- **portfolio:** tell the provider filter apart from the instrument filter with its own icon
- **portfolio:** keep group icons and title size on mobile
- **overview:** size the pie legend to its own card and round wedge coordinates
- **layout:** center the brand mark and let the sidebar toggle fill the topbar height
- **dev:** pass the keychain master key to docker compose in just all
- **layout:** keep the sidebar toggle on the topbar color while the sidebar is open
- **overview:** pass raw chart summary templates to avoid missing intl variables
- **layout:** inject the theme init script with next/script
- **myinvestor:** find the securities account instead of asking for it
- **history:** satisfy mypy in the backfill script
- **history:** serve today's point from the live valuation
- **portfolio:** spread the myinvestor gain over its positions
- **cartera:** show the iban from the server env when the api gives none
- **cartera:** read the iban variables from the root env file
- **theme:** serve the theme init script as a static file
- **privacy-mode:** mask prices, averages and axis in the asset price chart
- **ci:** run backend tests from the backend directory
- **ci:** audit backend dependencies with snyk as pip
- **ci:** give snyk a python 3.12 env with pip
- **ci:** fail snyk only on critical vulnerabilities
- **gains:** value orders as shares by price instead of the provider amount
- **provider-mark:** center the provider logo vertically with the row text
- **auth:** stop the redirect loop on a stale session cookie
- **layout:** show the app title in the header when the sidebar is hidden
- **layout:** skip the page skeleton on the sign-in pages
- **layout:** respect the safe area and the tab count in the bottom bar
- **layout:** animate menu icons on hover only for pointer devices
- **auth:** drop the dotted password placeholder
- **api:** wait up to two minutes for the connection token update
- **performance-chart:** build the axis year by hand to avoid a hydration mismatch
- **ui:** stop overlapping and clipped figures
- **ui:** improve targets, headings and contrast
- **backup:** make recovery usable and validate retention
- **psd2:** key movements by their stable reference only
- **classifier:** take a fee only from an outgoing amount
- **movements:** drop positional duplicates and reset incoming fees
- **backend:** patch debian shadow packages
- **frontend:** remove vulnerable shadcn dependencies
- **notifications:** offer the token only for its connection and an existing card
- **notifications:** highlight the provider card opened from an alert
- **connections:** send to sign-in on expired session and keep the in-flight state
- **portfolio:** show unverified zero balances as missing data
- **privacy:** fade only the new figures when toggling
- **portfolio:** keep node modules out of the client bundle
- **connections:** accept a list of forwarded hosts
- **summary:** keep search, portfolio and alerts when the summary fails
- **myinvestor:** import movements into the active connection
- **imports:** correct connection help
- **myinvestor:** mark as stock only confirmed shares
- **xray:** leave negative values out and date coverage correctly
- **mock:** render the lucide icons
- **mock:** align the design tokens with the frontend
- **mock:** keep the tab and filters on uncaptured views
- **mock:** open the account menu
- **mock:** reset the phone tabs when going back
- **mock:** update the toolbar color with the theme
- **mock:** block the ibans of every fixture provider
- **mock:** stop the build when interrupted
- **models:** delete connection data when closing an account
- **db:** hide sql parameters in errors
- **profile:** use a single database session per request
- **profile:** declare the amount limits in the contract
- **profile:** read stored values without re-applying input rules
- **profile:** store a blank label as null
- **connections:** use one database connection to store a session token
- **frontend:** upgrade next to a patched release
- **frontend:** override vulnerable transitive dependencies
- **profile:** assign each payslip to its pay month
- **profile:** follow a change of pay level
- **profile:** keep an import when the estimate fails
- **profile:** clear suggestions without connections
- **profile:** keep an extra instalment paid at month end
- **profile:** count a payer once across file and api movements
- **profile:** keep a gross variable unknown without a base salary
- **profile:** keep overtime out of the extra instalments
- **profile:** add up a salary paid in several parts
- **profile:** lower confidence for stale or unconverted extras
- **skills:** accept an issue url in the build skill

### Documentation

- **readme:** rename app to assets & funds (a&f)
- **research:** add phase 1 data source research per provider
- **research:** prefer psd2 and official csv export for trade republic
- **research:** add private api feasibility per provider
- **research:** add existing typescript and python libraries per provider
- **research:** switch backend stack to python fastapi and pydantic
- **research:** expand myinvestor access options
- **research:** choose pytr and psd2 for trade republic with universal file fallback
- **research:** add cryptocurrency access analysis
- **research:** add trade republic route discovery and allowlist
- **research:** trim trailing whitespace
- **research:** add revolut open banking api analysis
- **research:** add phase 2 secondary data analysis
- **research:** move cryptocurrency section from phase 1 to phase 2
- **research:** add global portfolio x-ray model
- **api:** use committed openapi.json as backend contract
- **design:** require unified mock-based design for generated documents
- **i18n:** add spanish and english language switch requirement
- **architecture:** add phase 3 architecture diagrams
- **architecture:** replace mermaid diagrams with draw.io
- **architecture:** confirm cli writes, postgresql and local-then-server deployment
- **architecture:** align router endpoints with api contract
- **backend:** add phase 4 implementation plan
- **frontend:** add phase 5 implementation plan with mock data
- **backend:** record h3 measurement
- **backend:** note h4 progress
- **backend:** postpone trade republic
- **backend:** narrow h4 to owned accounts
- **backend:** limit h4 parsers to myinvestor
- **backend:** fix manual entry examples
- **backend:** close h4
- **frontend:** require a stale-balance warning for psd2 accounts
- **frontend:** describe layout, privacy mode and portfolio filters
- **frontend:** document api mode and error states
- **myinvestor:** record the manual token decision for h7
- **frontend:** note the token update as the only write
- **psd2:** record the h5 decisions and test an expired consent
- **readme:** rewrite as a short overview with run instructions
- **operations:** fix the order status comment
- **coding-rules:** leave the done status to the close-issues workflow
- **coding-rules:** set the pull request title format
- **github:** move the pull request title format into a pr template
- **github:** structure the pr template in summary, how to test and notes
- **coding-rules:** keep the pr title format as a rule
- **plan:** move the vpn access out of h11 into h12
- **deploy:** document the setup on the local mac
- **workflow:** publish shared development guide
- **plan:** note that the backup agent needs the mac awake
- **architecture:** add the gcp deployment design
- **plan:** add the gcp deployment milestones
- **plan:** rename h11 to encrypted backups
- **architecture:** add external connections and the backend diagram
- **architecture:** add the psd2 consent flow diagram
- **plan:** correct the psd2 callback risk
- **plan:** drop the callback from the psd2 consent notes
- **plan:** fix the gcp milestone order, backup and restore steps
- **architecture:** fix the gcp restore path and stale diagram labels
- **plan:** complete the gcp milestone tasks and criteria
- **architecture:** correct the gcp egress, secrets and stage notes
- **plan:** close gaps in the gcp milestones
- **architecture:** record the caddy secret access risk
- **conventions:** address the user with the informal form
- **design:** record the app measures and the theme selector
- **psd2:** record bank synchronization results
- **api:** point to the closed list of own writes
- **profile:** state which deduction figures are verified
- **agents:** describe the automatic changelog

### Style

- **theme:** map mock tokens to tailwind theme
- **portfolio:** use a muted warning icon for the missing sri note
- **portfolio:** give the cash columns equal widths and align header padding
- **portfolio:** colour the pie slices, drop their borders and highlight only from the legend
- **portfolio:** shrink the idle pie hint to one line and fix its wording
- **portfolio:** lay the position details out on a single line
- **portfolio:** rename accumulated value to return
- **portfolio:** give the positions columns uniform widths
- **portfolio:** list funds first, then etfs and stocks
- **portfolio:** center the cash summary tiles vertically
- **layout:** center the footer and set it apart with a background and a top border
- **layout:** put the footer links and icons on one row and enlarge the links
- **legal:** shrink the page intro and balance its line breaks
- **overview:** center the key figure cards vertically
- **portfolio:** tighten spacing and fit position and cash tables on mobile
- **layout:** reduce the footer link text size
- **theme:** apply the new light and dark palettes to surfaces and chart colors
- **theme:** brighten the blue and teal chart colors
- **theme:** swap the yellow and purple chart colors between modes
- **theme:** spread chart color lightness and separate pie slices with an edge
- **overview:** remove the edge around pie slices
- **privacy:** use five spaced squares for the masked figure
- **overview:** add a warning icon to the stale data notice
- **auth:** widen the tagline so it fits two lines
- **charts:** format the chart components with prettier
- **auth:** shrink the sample chart so the sign-in page does not scroll
- **myinvestor:** shorten the adapter docstring
- **portfolio:** lay out position details as a stats column beside the price chart
- **portfolio:** cap the price chart width and move the stats to a ruled column on its right
- **auth:** separate the sign-in action from the switch to the other mode
- **docs:** trim trailing whitespace in the phase 3 diagrams
- **layout:** make the header logo bigger
- **operations:** align the width of the two filter rows
- **operations:** shorten the note on orders in progress
- **layout:** put the loading spinner back beside the title
- **finance:** make amounts bolder and larger in the operations and portfolio tables
- **operations:** color the order status green, amber and red
- **sidebar:** align the app title with the nav icons
- **topbar:** separate profile from settings and enlarge the logo
- **overview:** add icons and bold key figures in ibm plex sans
- **overview:** show the change-this-year note as a hover tip
- **overview:** separate gain amounts from their percentages
- **ui:** give page titles a heavier weight and an accent bar
- **auth:** keep a solid background behind the sign-in form
- **auth:** lighten the app name weight
- **theme:** unify focus and fix colour contrast in both themes
- **ui:** sign variations and reuse shared components
- **charts:** make the charts readable and keyboard operable
- **ui:** align icons, motion and sign-in with the design system
- **overview:** show the yearly change note on a delayed hover
- **portfolio:** fit the narrow layout of positions and cash
- **portfolio:** show a dash for gains from sources that failed
- **portfolio:** give mobile rows more room and keep the link with the name
- **theme:** group the theme options into one segmented control
- **auth:** center the authentication panels
- **auth:** widen the margins around the authentication widgets

### Tests

- **privacy-mode:** drop a redundant assertion from the price chart test

### Chores

- **mock:** add initial frontend mock of the asset management app
- **skills:** add python conventions skill
- **skills:** add typescript conventions skill
- **pre-commit:** add yaml, json, secrets, ruff, pytest and frontend hooks
- **skills:** extend python and typescript conventions with fixed toolchain
- **skills:** add structured otel logging format to python conventions
- **pre-commit:** add mypy strict hook and skill rule
- **backend:** scaffold project with uv, ruff, mypy and pytest
- **docker:** add compose file for backend and postgres
- **openapi:** export contract and check it in pre-commit
- **frontend:** scaffold next.js app with bun and strict typescript
- **frontend:** allow 127.0.0.1 as dev origin
- **frontend:** regenerate the API client with the unauthenticated problem code
- **compose:** publish the database port on loopback for the frontend auth
- **dev:** add make targets for services, format and tests
- **dev:** migrate the make targets to a justfile
- **skills:** add the always-active coding rules skill
- **operations:** remove duplicated provider lookup, side and detail markup
- **documents:** use the shared pagination component
- **ci:** add workflow for unit tests, snyk and gitguardian
- **skills:** require a github issue per plan with board status tracking
- **ci:** close linked issues and set them to done on merge
- **pre-commit:** check the branch name follows the slug
- **ci:** drop the close-issues workflow covered by github and the board
- **pages:** publish the mock on github pages after each merge
- copy Claude skills for agents
- **dev:** add local cleanup recipes
- **psd2:** record account validation progress
- **agents:** add planner, builder and explorer agents
- **agents:** add the codex versions of the agents
- **skills:** move the codex skills to .codex
- **pages:** publish the generated mock
- **mock:** remove the hand-made platform kit
- **skills:** add the build skill for codex and cursor
- **skills:** add the pr-review skill
- **ci:** run database tests against a postgres service
- **skills:** add the build skill for claude code, codex and cursor
- **skills:** add the plan skill for claude code, codex and cursor
- **skills:** drop the cursor copy of the plan skill
- **agents:** require removing merged worktrees
- **release:** add the changelog configuration and history

### Miscellaneous

- **site:** address visitors as tú in the mock
- **docs:** link import notes to the merged fix (#106)
