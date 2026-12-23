select table_name
from information_schema.tables
where table_schema = 'public'
and table_name in (
  'players',
  'beast_collection',
  'deposits',
  'withdrawals',
  'balance_ledger',
  'legacy_progress'
)
order by table_name;
