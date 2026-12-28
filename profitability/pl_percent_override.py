"""Add a "% of Income" column after each amount column of ERPNext's Profit and Loss Statement.

Every row is shown as a percentage of Total Income for the same period. Like
profitability_analysis_override, ERPNext's report file is left untouched: its `execute` and
`execute_snapshot_report` are wrapped once per process from the before_request / before_job hooks.
Growth and Margin views already show percentages, and report templates use their own layout,
so those are returned unchanged.
"""

import frappe
from frappe import _
from frappe.utils import flt


def apply():
	from erpnext.accounts.report.profit_and_loss_statement import profit_and_loss_statement as report

	if getattr(report, "_income_percent_added", False):
		return

	def wrap(original):
		def wrapped(filters=None):
			res = original(filters)
			add_income_percent_columns(res, frappe._dict(filters or {}))
			return res

		return wrapped

	report.execute = wrap(report.execute)
	if hasattr(report, "execute_snapshot_report"):
		report.execute_snapshot_report = wrap(report.execute_snapshot_report)
	report._income_percent_added = True


def add_income_percent_columns(res, filters):
	if filters.get("report_template") or filters.get("selected_view") in ("Growth", "Margin"):
		return
	if not isinstance(res, (list, tuple)) or len(res) < 2 or not res[0] or not res[1]:
		return

	columns, data = res[0], res[1]
	total_income = "'" + _("Total {0} ({1})").format(_("Income"), _("Credit")) + "'"
	base = next((row for row in data if row and row.get("account") == total_income), None)
	if not base:
		return

	amount_keys = []
	new_columns = []
	for col in columns:
		new_columns.append(col)
		if col.get("fieldtype") == "Currency":
			amount_keys.append(col["fieldname"])
			new_columns.append(
				{
					"fieldname": col["fieldname"] + "_pct",
					"label": _("{0} %").format(col.get("label") or ""),
					"fieldtype": "Percent",
					"precision": 2,
					"width": 110,
				}
			)
	columns[:] = new_columns

	for row in data:
		if not row:
			continue
		for key in amount_keys:
			income = flt(base.get(key))
			value = row.get(key)
			row[key + "_pct"] = flt(flt(value) / income * 100, 2) if income and value is not None else None
