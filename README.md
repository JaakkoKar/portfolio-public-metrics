# Portfolio Metrics

## [Avaa seuranta](https://jaakkokar.github.io/portfolio-public-metrics/)

Klikkaa **Avaa seuranta** nähdäksesi paperikokeen tuloskäyrän ja päivätilastot. Sivu aukeaa selaimessa ilman GitHub-tiliä.

A standalone, public daily dashboard for a simulated paper experiment. Public repository: https://github.com/JaakkoKar/portfolio-public-metrics. It publishes only portfolio-level daily aggregates. There are no embedded results, demonstration observations, external fonts, analytics services or third-party JavaScript dependencies.

The initial page waits for a verified publication. It does not substitute a flat curve or zero performance for missing information.

## GitHub Pages

Publish this directory as a static GitHub Pages site. All asset paths are relative, so a repository project URL works without a build step. The site source contains only the public interface and its daily-data consumer.

Configure the two public values in config.js:

- endpoint: the HTTPS URL of the separate public daily projection function, ending in /functions/v1/portfolio-public, or the URL of a public .json snapshot.
- repositoryUrl: the HTTPS GitHub URL for this public repository; optional.

These values are public. Account credentials, private data-source URLs and execution-system code do not belong in this repository. Requests to the projection contain no authentication information.

The dashboard checks the feed on a fixed five-minute interval. This does not publish new intraday observations. Publication eligibility and the fixed daily release cutoff are enforced by the separate projection service, not by the visitor's browser.

## Public data contract

The consumer accepts schema_version 1 with exactly these top-level fields:

    schema_version
    currency
    publication_date
    coverage_through
    daily
    portfolio

currency is USD. publication_date and coverage_through are calendar dates in YYYY-MM-DD form, or null before a publication or coverage exists. No time-of-day fields are accepted. Observation begins on 9 December 2026. A daily release is eligible at 17:00 America/New_York; corrections to previous days are also released only in that fixed daily batch.

Each daily record contains exactly:

    date, status, net_r, net_usd, equity_r, equity_usd

status is certified, incomplete or missing. All four numeric fields must be null for incomplete and missing records. The chart breaks its line at those records. It never replaces them with zero.

The portfolio object contains exactly:

    certified_days, trades, wins, win_rate, net_r, net_usd,
    profit_factor_r, average_trade_r, max_drawdown_r, max_drawdown_usd

win_rate is a fraction from 0 to 1. Net and equity in R, and the profit factor, use the portfolio's internal risk weighting. average_trade_r is the mean of individual trade R values before that weighting. USD fields are sums of modeled closed trades; they are not an account balance or a capital return.

With no certified days, counts are zero and all performance values are null. The interface displays an unmeasured state. A certified day with no trades may legitimately have a measured zero result.

The consumer checks the exact field allowlist, currency, date validity and order, status/null rules, counts, cumulative equity and daily-closing drawdown consistency. Reconciliation permits a count-dependent rounding budget (one millionth of R and one cent per observation) because the publisher rounds daily values and cumulative values independently. Materially inconsistent values are rejected. Unexpected fields or invalid data are rejected without displaying the new payload. A failed refresh retains the last valid publication with a visible update warning.

## Interpretation

All displayed performance is simulated. A certified status means technical reconciliation of a complete daily observation, not an audit of actual financial executions. Maximum drawdown is calculated from closed daily values, excluding intraday mark-to-market excursions. Incomplete and missing sessions are visible and do not enter the performance statistics.

The public dataset contains no trade-level times, prices, positions, individual model identities or trading rules. Any public exports must retain the same daily-only field allowlist.

