# Database relationships

```mermaid
erDiagram
    FAMILY ||--o{ FAMILY_MEMBER : contains
    APP_USER ||--o{ FAMILY_MEMBER : joins
    FAMILY ||--o{ CATEGORY : owns
    CATEGORY ||--o{ MONTHLY_LIMIT : plans
    CATEGORY ||--o{ EXPENSE : categorizes
    FAMILY_MEMBER ||--o{ EXPENSE : records
    FAMILY_MEMBER ||--o{ INCOME : records
    MONTHLY_LIMIT ||--o{ LIMIT_CHANGE_LOG : tracks
    APP_USER ||--o{ LIMIT_CHANGE_LOG : changes
    FAMILY ||--o{ SAVINGS_GOAL : saves_for
    SAVINGS_GOAL ||--o{ GOAL_CONTRIBUTION : records
    APP_USER ||--o{ GOAL_CONTRIBUTION : adds
    FAMILY ||--o{ PURCHASE_REQUEST : receives
    FAMILY_MEMBER ||--o{ PURCHASE_REQUEST : asks
    APP_USER ||--o{ USER_SESSION : signs_in
    APP_USER ||--o{ PASSWORD_RESET : resets
    APP_USER ||--o{ NOTIFICATION : receives
    FAMILY {
        int id PK
        varchar name
        char currency
        date created_date
    }
    APP_USER {
        int id PK
        varchar full_name
        varchar email UK
        varchar password_hash
    }
    FAMILY_MEMBER {
        int family_id PK,FK
        int user_id PK,FK
        varchar role
        date joined_date
    }
    CATEGORY {
        int id PK
        int family_id FK
        varchar name
        boolean is_active
    }
    MONTHLY_LIMIT {
        int id PK
        int category_id FK
        char budget_month
        int limit_kzt
    }
    EXPENSE {
        int id PK
        int family_id FK
        int user_id FK
        int category_id FK
        int amount_kzt
        date expense_date
        timestamp created_at
        varchar receipt_photo
        varchar status
        varchar client_request_id UK
        varchar note
    }
    LIMIT_CHANGE_LOG {
        int id PK
        int limit_id FK
        int changed_by FK
        int old_kzt
        int new_kzt
        timestamp changed_at
        varchar reason
    }
    INCOME {
        int id PK
        int family_id FK
        int user_id FK
        int amount_kzt
        date income_date
        varchar source
        varchar client_request_id UK
    }
    SAVINGS_GOAL {
        int id PK
        int family_id FK
        varchar name
        int target_kzt
        int saved_kzt
        date deadline
        timestamp created_at
    }
    GOAL_CONTRIBUTION {
        int id PK
        int goal_id FK
        int user_id FK
        int amount_kzt
        varchar kind
        timestamp created_at
    }
    PURCHASE_REQUEST {
        int id PK
        int family_id FK
        int user_id FK
        int category_id FK
        int amount_kzt
        varchar note
        varchar status
        boolean auto
        int decided_by FK
        int expense_id FK
    }
    USER_SESSION {
        varchar id PK
        int user_id FK
        timestamp expires_at
        timestamp revoked_at
    }
    PASSWORD_RESET {
        int id PK
        int user_id FK
        varchar code_hash
        timestamp expires_at
        timestamp used_at
    }
    NOTIFICATION {
        int id PK
        int user_id FK
        int family_id FK
        varchar kind
        jsonb payload
        varchar dedupe_key
        timestamp read_at
    }
    RATE_LIMIT {
        varchar key PK
        timestamp window_start PK
        int hits
    }
    EXCHANGE_RATE {
        date rate_date PK
        char currency PK
        numeric rate_kzt
    }
```

Expense has composite foreign keys `(family_id, user_id)` → membership and `(family_id, category_id)` → category. Income also references composite household membership. Category names are unique within a household, ignoring case. Monthly limits are unique per category and month. No balance, spending total, or remaining total is persisted.

A savings goal belongs to one household. `saved_kzt` is the source amount for the goal (individual contributions are not kept as rows), so it is stored and changed with a single `UPDATE ... SET saved_kzt = saved_kzt + amount`. Check constraints keep the target between 1 and 1,000,000,000 KZT and the saved amount between 0 and 1,000,000,000 KZT.

`exchange_rate` is a cache of official National Bank of Kazakhstan rates and is not linked to a household. One row is the tenge price of one unit of a currency on one day; the primary key `(rate_date, currency)` prevents duplicates and `rate_kzt` must be positive.

`purchase_request` uses the same composite keys as `expense`, so a request cannot point at another household's member or category; its status is one of pending, approved, rejected, cancelled. `family.auto_approve_kzt` holds the auto-approve amount. `user_session` and `password_reset` belong to an account; reset codes are stored only as SHA-256 hashes. `notification` is unique per person and `dedupe_key`. `rate_limit` is a counter table with no links to other tables.

`goal_contribution` records every top-up (`top_up`, always positive) and every admin correction of a goal's saved amount (`correction`, positive or negative). `savings_goal.saved_kzt` stays the running total.
