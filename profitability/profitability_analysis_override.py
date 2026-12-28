"""Add a Gross Profit % column to ERPNext's Profitability Analysis report.

ERPNext's report file is left untouched (an update would overwrite an edit there). Its `execute`
is wrapped once per process, from the before_request / before_job hooks, so the report keeps its
own filters and logic and only gains the last column.
"""

import frappe
from frappe import _
from frappe.utils import flt


def apply():
	from erpnext.accounts.report.profitability_analysis import profitability_analysis as report

	if getattr(report, "_gross_profit_percent_added", False):
		return
	original_execute = report.execute

	def execute(filters=None):
		columns, data = original_execute(filters)
		columns.append(
			{
				"fieldname": "gross_profit_percent",
				"label": _("Gross Profit %"),
				"fieldtype": "Percent",
				"width": 140,
			}
		)
		for row in data or []:
			if isinstance(row, dict):
				income = flt(row.get("income"))
				row["gross_profit_percent"] = (
					flt(row.get("gross_profit_loss")) / income * 100 if income else None
				)
		return columns, data

	report.execute = execute
	report._gross_profit_percent_added = True
