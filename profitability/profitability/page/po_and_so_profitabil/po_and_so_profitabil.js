frappe.pages['po-and-so-profitabil'].on_page_load = function(wrapper) {
	var page = frappe.ui.make_app_page({
		parent: wrapper,
		title: 'PO and SO Profitability',
		single_column: true
	});

	var dashboard = new PoSoProfitabilityDashboard(page);
	dashboard.init();
};

function PoSoProfitabilityDashboard(page) {
	this.page = page;
	this.charts = {};
	this.currency = null;
	this.container = null;
}

PoSoProfitabilityDashboard.prototype.init = function() {
	add_inline_css();
	this.setup_filters();
	this.render_layout();
	this.set_loading(true);
	this.load_apexcharts()
		.then(() => this.refresh())
		.catch(() => this.refresh());
};

PoSoProfitabilityDashboard.prototype.setup_filters = function() {
	var default_company = frappe.defaults.get_user_default('Company');
	var default_to_date = frappe.datetime.get_today();
	var default_from_date = frappe.datetime.add_months(default_to_date, -3);

	this.page.add_field({
		fieldtype: 'Link',
		label: 'Company',
		fieldname: 'company',
		options: 'Company',
		default: default_company,
		reqd: 1
	});

	this.page.add_field({
		fieldtype: 'Date',
		label: 'From Date',
		fieldname: 'from_date',
		default: default_from_date
	});

	this.page.add_field({
		fieldtype: 'Date',
		label: 'To Date',
		fieldname: 'to_date',
		default: default_to_date
	});

	this.page.add_field({
		fieldtype: 'Link',
		label: 'Sales Order',
		fieldname: 'sales_order',
		options: 'Sales Order'
	});

	this.page.add_field({
		fieldtype: 'Link',
		label: 'Customer',
		fieldname: 'customer',
		options: 'Customer'
	});

	this.page.fields_dict.sales_order.get_query = () => {
		var company = this.page.fields_dict.company.get_value();
		if (!company) {
			return {};
		}
		return {
			filters: {
				company: company
			}
		};
	};

	var refresh_handler = () => this.refresh();
	Object.keys(this.page.fields_dict).forEach((key) => {
		var field = this.page.fields_dict[key];
		if (field && field.$input) {
			field.$input.on('change', refresh_handler);
		}
	});

	this.page.set_primary_action('Refresh', () => this.refresh(), 'refresh');
};

PoSoProfitabilityDashboard.prototype.render_layout = function() {
	this.container = $(`
		<div class="po-so-dashboard">
			<div class="po-so-hero">
				<div class="po-so-hero-title">Sales Order vs Purchase Order Profitability</div>
				<div class="po-so-hero-subtitle">Track PO coverage, procurement cost, and gross profit per sales order.</div>
			</div>
			<div class="po-so-kpi-grid"></div>
			<div class="po-so-chart-grid">
				<div class="po-so-card">
					<div class="po-so-card-title">Amount Comparison</div>
					<div class="po-so-chart" data-chart="amount"></div>
				</div>
				<div class="po-so-card">
					<div class="po-so-card-title">SO Coverage by PO</div>
					<div class="po-so-chart" data-chart="coverage"></div>
				</div>
				<div class="po-so-card po-so-card-wide">
					<div class="po-so-card-title">Monthly Profitability Trend</div>
					<div class="po-so-chart" data-chart="trend"></div>
				</div>
			</div>
			<div class="po-so-chart-grid po-so-chart-grid-secondary">
				<div class="po-so-card">
					<div class="po-so-card-title">PO Count per SO (Top 10)</div>
					<div class="po-so-chart" data-chart="po-count"></div>
				</div>
				<div class="po-so-card">
					<div class="po-so-card-title">Top 10 SO by PO Amount</div>
					<div class="po-so-chart" data-chart="top-so-po"></div>
				</div>
				<div class="po-so-card">
					<div class="po-so-card-title">Top Suppliers by PO Amount</div>
					<div class="po-so-chart" data-chart="top-suppliers"></div>
				</div>
				<div class="po-so-card">
					<div class="po-so-card-title">Expense Ratio Distribution</div>
					<div class="po-so-chart" data-chart="expense-dist"></div>
				</div>
				<div class="po-so-card po-so-card-wide">
					<div class="po-so-card-title">Customer SO vs PO Amount</div>
					<div class="po-so-chart" data-chart="customer-stack"></div>
				</div>
			</div>
			<div class="po-so-card po-so-table-card">
				<div class="po-so-card-title">Sales Order Breakdown</div>
				<div class="po-so-table-wrapper"></div>
			</div>
		</div>
	`).appendTo(this.page.main);
};

PoSoProfitabilityDashboard.prototype.set_loading = function(is_loading) {
	if (is_loading) {
		this.container.addClass('is-loading');
	} else {
		this.container.removeClass('is-loading');
	}
};

PoSoProfitabilityDashboard.prototype.load_apexcharts = function() {
	if (window.ApexCharts) {
		return Promise.resolve();
	}

	return frappe.require([
		'https://cdn.jsdelivr.net/npm/apexcharts@3.49.1/dist/apexcharts.min.js'
	]).catch(() => {
		return new Promise((resolve, reject) => {
			var script = document.createElement('script');
			script.src = 'https://cdn.jsdelivr.net/npm/apexcharts@3.49.1/dist/apexcharts.min.js';
			script.onload = resolve;
			script.onerror = reject;
			document.head.appendChild(script);
		});
	});
};

PoSoProfitabilityDashboard.prototype.refresh = function() {
	var company = this.page.fields_dict.company.get_value();
	if (!company) {
		frappe.msgprint('Please select a company to load profitability data.');
		return;
	}

	this.set_loading(true);
	this.destroy_charts();

	var request = frappe.call({
		method: 'profitability.profitability.page.po_and_so_profitabil.po_and_so_profitabil.get_po_so_profitability',
		args: this.get_filters(),
		callback: (response) => {
			var data = response.message || {};
			this.currency = data.currency || null;
			var rows = data.table_rows || [];
			data.expense_buckets = this.ensure_expense_buckets(data.expense_buckets, rows);
			data.customer_summary = this.ensure_customer_summary(data.customer_summary, rows);
			this.render_kpis(data.summary || {});
			this.render_charts(data);
			this.render_table(rows);
			this.load_top_suppliers_fallback(data, this.get_filters());
		}
	});

	request.always(() => {
		this.set_loading(false);
	});
};

PoSoProfitabilityDashboard.prototype.get_filters = function() {
	return {
		company: this.page.fields_dict.company.get_value(),
		from_date: this.page.fields_dict.from_date.get_value(),
		to_date: this.page.fields_dict.to_date.get_value(),
		sales_order: this.page.fields_dict.sales_order.get_value(),
		customer: this.page.fields_dict.customer.get_value()
	};
};

PoSoProfitabilityDashboard.prototype.render_kpis = function(summary) {
	var kpi_grid = this.container.find('.po-so-kpi-grid');

	var kpis = [
		{ label: 'Total Sales Orders', value: summary.so_count || 0 },
		{ label: 'Total SO Amount', value: this.format_currency(summary.so_amount) },
		{ label: 'Total PO Amount', value: this.format_currency(summary.po_amount) },
		{ label: 'Gross Profit', value: this.format_currency(summary.gross_profit) },
		{ label: 'POs Created', value: summary.po_count || 0 },
		{ label: 'PO per SO', value: this.format_ratio(summary.po_per_so) },
		{ label: 'Expense Ratio', value: this.format_ratio(summary.expense_ratio) }
	];

	var kpi_html = kpis.map((kpi) => `
		<div class="po-so-kpi">
			<div class="po-so-kpi-label">${frappe.utils.escape_html(kpi.label)}</div>
			<div class="po-so-kpi-value">${kpi.value}</div>
		</div>
	`).join('');

	kpi_grid.html(kpi_html);
};

PoSoProfitabilityDashboard.prototype.render_charts = function(data) {
	if (!window.ApexCharts) {
		this.container.find('.po-so-chart').html(
			'<div class="text-muted text-center">ApexCharts failed to load. Charts are unavailable.</div>'
		);
		return;
	}

	this.render_amount_chart(data.summary || {});
	this.render_coverage_chart(data.summary || {});
	this.render_trend_chart(data.monthly_trend || []);
	this.render_po_count_chart(data.table_rows || []);
	this.render_top_so_po_chart(data.table_rows || []);
	this.render_top_suppliers_chart(data.top_suppliers || []);
	this.render_expense_distribution_chart(data.expense_buckets || []);
	this.render_customer_stack_chart(data.customer_summary || []);
};

PoSoProfitabilityDashboard.prototype.render_amount_chart = function(summary) {
	var target = this.container.find('[data-chart="amount"]');
	var series = [
		{
			name: 'Amount',
			data: [
				summary.so_amount || 0,
				summary.po_amount || 0,
				summary.gross_profit || 0
			]
		}
	];

	var options = {
		chart: {
			type: 'bar',
			height: 280,
			toolbar: { show: false }
		},
		plotOptions: {
			bar: {
				columnWidth: '45%',
				distributed: true,
				borderRadius: 6
			}
		},
		dataLabels: { enabled: false },
		colors: ['#0F8B8D', '#F2A65A', '#335C81'],
		xaxis: {
			categories: ['SO Amount', 'PO Amount', 'Gross Profit'],
			labels: { style: { fontSize: '12px' } }
		},
		yaxis: {
			labels: {
				formatter: (value) => this.format_axis_currency(value)
			}
		},
		tooltip: {
			y: {
				formatter: (value) => this.format_currency(value)
			}
		}
	};

	this.charts.amount = new ApexCharts(target[0], Object.assign(options, { series: series }));
	this.charts.amount.render();
};

PoSoProfitabilityDashboard.prototype.render_coverage_chart = function(summary) {
	var target = this.container.find('[data-chart="coverage"]');
	var labels = ['SO with PO', 'SO without PO'];
	var series = [summary.so_with_po_count || 0, summary.so_without_po_count || 0];

	var options = {
		chart: {
			type: 'donut',
			height: 280
		},
		labels: labels,
		colors: ['#3AA655', '#D1495B'],
		dataLabels: { enabled: false },
		legend: { position: 'bottom' },
		tooltip: {
			y: {
				formatter: (value) => value
			}
		}
	};

	this.charts.coverage = new ApexCharts(target[0], Object.assign(options, { series: series }));
	this.charts.coverage.render();
};

PoSoProfitabilityDashboard.prototype.render_trend_chart = function(monthly_trend) {
	var target = this.container.find('[data-chart="trend"]');
	var categories = monthly_trend.map((row) => this.format_month(row.month));
	var series = [
		{ name: 'SO Amount', data: monthly_trend.map((row) => row.so_amount || 0) },
		{ name: 'PO Amount', data: monthly_trend.map((row) => row.po_amount || 0) },
		{ name: 'Gross Profit', data: monthly_trend.map((row) => row.gross_profit || 0) }
	];

	var options = {
		chart: {
			type: 'line',
			height: 300,
			toolbar: { show: false }
		},
		stroke: {
			curve: 'smooth',
			width: 3
		},
		colors: ['#0F8B8D', '#F2A65A', '#335C81'],
		dataLabels: { enabled: false },
		xaxis: {
			categories: categories,
			labels: { style: { fontSize: '12px' } }
		},
		yaxis: {
			labels: {
				formatter: (value) => this.format_axis_currency(value)
			}
		},
		tooltip: {
			y: {
				formatter: (value) => this.format_currency(value)
			}
		}
	};

	this.charts.trend = new ApexCharts(target[0], Object.assign(options, { series: series }));
	this.charts.trend.render();
};

PoSoProfitabilityDashboard.prototype.render_po_count_chart = function(rows) {
	var target = this.container.find('[data-chart="po-count"]');
	var sorted = rows.slice().sort((a, b) => (b.po_count || 0) - (a.po_count || 0)).slice(0, 10);
	var categories = sorted.map((row) => row.sales_order || '');
	var series = [{ name: 'PO Count', data: sorted.map((row) => row.po_count || 0) }];

	var options = {
		chart: {
			type: 'bar',
			height: 280,
			toolbar: { show: false }
		},
		plotOptions: {
			bar: {
				horizontal: true,
				barHeight: '60%',
				borderRadius: 6
			}
		},
		dataLabels: { enabled: false },
		colors: ['#335C81'],
		xaxis: {
			categories: categories,
			labels: { style: { fontSize: '12px' } }
		},
		tooltip: {
			y: {
				formatter: (value) => value
			}
		}
	};

	this.charts.poCount = new ApexCharts(target[0], Object.assign(options, { series: series }));
	this.charts.poCount.render();
};

PoSoProfitabilityDashboard.prototype.render_top_so_po_chart = function(rows) {
	var target = this.container.find('[data-chart="top-so-po"]');
	var sorted = rows.slice().sort((a, b) => (b.po_amount || 0) - (a.po_amount || 0)).slice(0, 10);
	var categories = sorted.map((row) => row.sales_order || '');
	var series = [{ name: 'PO Amount', data: sorted.map((row) => row.po_amount || 0) }];

	var options = {
		chart: {
			type: 'bar',
			height: 280,
			toolbar: { show: false }
		},
		plotOptions: {
			bar: {
				columnWidth: '55%',
				borderRadius: 6
			}
		},
		dataLabels: { enabled: false },
		colors: ['#F2A65A'],
		xaxis: {
			categories: categories,
			labels: { rotate: -45, style: { fontSize: '11px' } }
		},
		yaxis: {
			labels: { formatter: (value) => this.format_axis_currency(value) }
		},
		tooltip: {
			y: { formatter: (value) => this.format_currency(value) }
		}
	};

	this.charts.topSoPo = new ApexCharts(target[0], Object.assign(options, { series: series }));
	this.charts.topSoPo.render();
};

PoSoProfitabilityDashboard.prototype.render_top_suppliers_chart = function(suppliers) {
	var target = this.container.find('[data-chart="top-suppliers"]');
	if (!suppliers.length) {
		target.html('<div class="text-muted text-center">No supplier data available for the selected filters.</div>');
		return;
	}

	var categories = suppliers.map((row) => row.supplier || 'Unknown Supplier');
	var series = [{ name: 'PO Amount', data: suppliers.map((row) => flt(row.po_amount) || 0) }];

	var options = {
		chart: {
			type: 'bar',
			height: 280,
			toolbar: { show: false }
		},
		plotOptions: {
			bar: {
				columnWidth: '55%',
				borderRadius: 6
			}
		},
		dataLabels: { enabled: false },
		colors: ['#0F8B8D'],
		xaxis: {
			categories: categories,
			labels: { rotate: -45, style: { fontSize: '11px' } }
		},
		yaxis: {
			labels: { formatter: (value) => this.format_axis_currency(value) }
		},
		tooltip: {
			y: { formatter: (value) => this.format_currency(value) }
		}
	};

	this.charts.topSuppliers = new ApexCharts(target[0], Object.assign(options, { series: series }));
	this.charts.topSuppliers.render();
};

PoSoProfitabilityDashboard.prototype.ensure_expense_buckets = function(buckets, rows) {
	if (buckets && buckets.length) {
		return buckets;
	}
	var computed = [
		{ label: '0-25%', count: 0 },
		{ label: '25-50%', count: 0 },
		{ label: '50-75%', count: 0 },
		{ label: '75-100%', count: 0 },
		{ label: '100%+', count: 0 }
	];

	rows.forEach((row) => {
		var ratio = flt(row.expense_ratio) * 100;
		if (ratio < 25) {
			computed[0].count += 1;
		} else if (ratio < 50) {
			computed[1].count += 1;
		} else if (ratio < 75) {
			computed[2].count += 1;
		} else if (ratio < 100) {
			computed[3].count += 1;
		} else {
			computed[4].count += 1;
		}
	});

	return computed;
};

PoSoProfitabilityDashboard.prototype.ensure_customer_summary = function(customers, rows) {
	if (customers && customers.length) {
		return customers;
	}

	var map = {};
	rows.forEach((row) => {
		if (!row.customer) {
			return;
		}
		var entry = map[row.customer] || { customer: row.customer, so_amount: 0, po_amount: 0 };
		entry.so_amount += flt(row.so_amount);
		entry.po_amount += flt(row.po_amount);
		map[row.customer] = entry;
	});

	var computed = Object.values(map)
		.sort((a, b) => b.so_amount - a.so_amount)
		.slice(0, 10);

	return computed;
};

PoSoProfitabilityDashboard.prototype.load_top_suppliers_fallback = function(data, filters) {
	if (data.top_suppliers && data.top_suppliers.length) {
		return;
	}
	if (!filters.sales_order) {
		return;
	}

	this.fetch_top_suppliers_from_server(filters.sales_order, filters.company)
		.then((suppliers) => {
			if (!suppliers.length) {
				return;
			}
			if (this.charts.topSuppliers && this.charts.topSuppliers.destroy) {
				this.charts.topSuppliers.destroy();
				this.charts.topSuppliers = null;
			}
			this.render_top_suppliers_chart(suppliers);
		})
		.catch(() => {
			// Ignore fallback failures.
		});
};

PoSoProfitabilityDashboard.prototype.fetch_top_suppliers_from_server = function(sales_order, company) {
	return new Promise((resolve, reject) => {
		frappe.call({
			method: 'profitability.profitability.page.po_and_so_profitabil.po_and_so_profitabil.get_top_suppliers_for_sales_order',
			args: {
				sales_order: sales_order,
				company: company
			},
			callback: (response) => {
				resolve(response.message || []);
			},
			error: reject
		});
	});
};

PoSoProfitabilityDashboard.prototype.render_expense_distribution_chart = function(buckets) {
	var target = this.container.find('[data-chart="expense-dist"]');
	var total = buckets.reduce((sum, row) => sum + (row.count || 0), 0);
	if (!total) {
		target.html('<div class="text-muted text-center">No expense ratio data available for the selected filters.</div>');
		return;
	}

	var categories = buckets.map((row) => row.label || '');
	var series = [{ name: 'SO Count', data: buckets.map((row) => flt(row.count) || 0) }];

	var options = {
		chart: {
			type: 'bar',
			height: 280,
			toolbar: { show: false }
		},
		plotOptions: {
			bar: {
				columnWidth: '55%',
				borderRadius: 6
			}
		},
		dataLabels: { enabled: false },
		colors: ['#D1495B'],
		xaxis: {
			categories: categories,
			labels: { style: { fontSize: '12px' } }
		},
		yaxis: {
			labels: { formatter: (value) => value.toFixed(0) }
		}
	};

	this.charts.expenseDist = new ApexCharts(target[0], Object.assign(options, { series: series }));
	this.charts.expenseDist.render();
};

PoSoProfitabilityDashboard.prototype.render_customer_stack_chart = function(customers) {
	var target = this.container.find('[data-chart="customer-stack"]');
	if (!customers.length) {
		target.html('<div class="text-muted text-center">No customer data available for the selected filters.</div>');
		return;
	}

	var categories = customers.map((row) => row.customer || 'Unknown Customer');
	var series = [
		{ name: 'SO Amount', data: customers.map((row) => flt(row.so_amount) || 0) },
		{ name: 'PO Amount', data: customers.map((row) => flt(row.po_amount) || 0) }
	];

	var options = {
		chart: {
			type: 'bar',
			height: 300,
			stacked: true,
			toolbar: { show: false }
		},
		plotOptions: {
			bar: {
				columnWidth: '50%',
				borderRadius: 4
			}
		},
		dataLabels: { enabled: false },
		colors: ['#335C81', '#F2A65A'],
		xaxis: {
			categories: categories,
			labels: { rotate: -45, style: { fontSize: '11px' } }
		},
		yaxis: {
			labels: { formatter: (value) => this.format_axis_currency(value) }
		},
		tooltip: {
			y: { formatter: (value) => this.format_currency(value) }
		}
	};

	this.charts.customerStack = new ApexCharts(target[0], Object.assign(options, { series: series }));
	this.charts.customerStack.render();
};

PoSoProfitabilityDashboard.prototype.render_table = function(rows) {
	var table_container = this.container.find('.po-so-table-wrapper');

	if (!rows.length) {
		table_container.html('<div class="text-muted text-center">No sales orders found for the selected filters.</div>');
		return;
	}

	var totals = rows.reduce((acc, row) => {
		acc.so_amount += flt(row.so_amount);
		acc.po_amount += flt(row.po_amount);
		acc.gross_profit += flt(row.gross_profit);
		acc.po_count += flt(row.po_count);
		return acc;
	}, { so_amount: 0, po_amount: 0, gross_profit: 0, po_count: 0 });

	var table_html = `
		<div class="table-responsive">
			<table class="table table-hover po-so-table">
				<thead>
					<tr>
						<th>Sales Order</th>
						<th>Customer</th>
						<th class="text-right">SO Amount</th>
						<th class="text-right">PO Count</th>
						<th class="text-right">PO Amount</th>
						<th class="text-right">Gross Profit</th>
						<th class="text-right">Expense Ratio</th>
					</tr>
				</thead>
				<tbody>
					${rows.map((row) => `
						<tr>
							<td>${frappe.utils.escape_html(row.sales_order || '')}</td>
							<td>${frappe.utils.escape_html(row.customer || '')}</td>
							<td class="text-right">${this.format_currency(row.so_amount)}</td>
							<td class="text-right">${row.po_count || 0}</td>
							<td class="text-right">${this.format_currency(row.po_amount)}</td>
							<td class="text-right ${flt(row.gross_profit) < 0 ? 'is-negative' : 'is-positive'}">
								<span class="po-so-badge">
									${this.format_currency(row.gross_profit)}
								</span>
							</td>
							<td class="text-right">
								<div class="po-so-ratio">
									<span>${this.format_ratio(row.expense_ratio)}</span>
									<div class="po-so-ratio-bar">
										<div class="po-so-ratio-fill" style="width:${Math.min(100, Math.max(0, flt(row.expense_ratio) * 100))}%;"></div>
									</div>
								</div>
							</td>
						</tr>
					`).join('')}
				</tbody>
				<tfoot>
					<tr>
						<td colspan="2" class="po-so-total-label">Totals</td>
						<td class="text-right">${this.format_currency(totals.so_amount)}</td>
						<td class="text-right">${totals.po_count}</td>
						<td class="text-right">${this.format_currency(totals.po_amount)}</td>
						<td class="text-right ${totals.gross_profit < 0 ? 'is-negative' : 'is-positive'}">
							<span class="po-so-badge">${this.format_currency(totals.gross_profit)}</span>
						</td>
						<td class="text-right">—</td>
					</tr>
				</tfoot>
			</table>
		</div>
	`;

	table_container.html(table_html);
};

PoSoProfitabilityDashboard.prototype.destroy_charts = function() {
	Object.keys(this.charts).forEach((key) => {
		if (this.charts[key] && this.charts[key].destroy) {
			this.charts[key].destroy();
		}
	});
	this.charts = {};
};

PoSoProfitabilityDashboard.prototype.format_currency = function(value) {
	if (value === null || value === undefined) {
		return '-';
	}
	if (this.currency) {
		return format_currency(value, this.currency);
	}
	return format_currency(value);
};

PoSoProfitabilityDashboard.prototype.format_axis_currency = function(value) {
	if (value === null || value === undefined) {
		return '';
	}
	var abs_value = Math.abs(value);
	if (abs_value >= 1000000) {
		return (value / 1000000).toFixed(1) + 'M';
	}
	if (abs_value >= 1000) {
		return (value / 1000).toFixed(1) + 'K';
	}
	return value.toFixed(0);
};

PoSoProfitabilityDashboard.prototype.format_ratio = function(value) {
	var ratio = flt(value) * 100;
	return ratio.toFixed(1) + '%';
};

PoSoProfitabilityDashboard.prototype.format_month = function(month) {
	if (!month) {
		return '';
	}
	var parts = month.split('-');
	if (parts.length !== 2) {
		return month;
	}
	var year = parts[0];
	var month_index = parseInt(parts[1], 10) - 1;
	var date = new Date(year, month_index, 1);
	var label = date.toLocaleString('en', { month: 'short' });
	return label + ' ' + year;
};

function add_inline_css() {
	var css = `
		.po-so-dashboard {
			padding: 20px;
		}

		.po-so-dashboard.is-loading {
			opacity: 0.6;
			pointer-events: none;
		}

		.po-so-hero {
			background: linear-gradient(120deg, #0F8B8D, #335C81);
			border-radius: 14px;
			color: #ffffff;
			padding: 18px 22px;
			margin-bottom: 18px;
			box-shadow: 0 8px 18px rgba(15, 139, 141, 0.25);
		}

		.po-so-hero-title {
			font-size: 20px;
			font-weight: 600;
		}

		.po-so-hero-subtitle {
			font-size: 13px;
			opacity: 0.9;
			margin-top: 4px;
		}

		.po-so-kpi-grid {
			display: grid;
			grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
			gap: 12px;
			margin-bottom: 18px;
		}

		.po-so-kpi {
			background: #ffffff;
			border: 1px solid #e7e7e7;
			border-radius: 12px;
			padding: 12px 14px;
			box-shadow: 0 4px 10px rgba(0, 0, 0, 0.04);
		}

		.po-so-kpi-label {
			text-transform: uppercase;
			letter-spacing: 0.6px;
			font-size: 11px;
			color: #667085;
		}

		.po-so-kpi-value {
			font-size: 18px;
			font-weight: 600;
			color: #1f2937;
			margin-top: 6px;
		}

		.po-so-chart-grid {
			display: grid;
			grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
			gap: 16px;
			margin-bottom: 18px;
		}

		.po-so-card {
			background: #ffffff;
			border: 1px solid #e7e7e7;
			border-radius: 12px;
			padding: 14px 16px;
			box-shadow: 0 4px 12px rgba(0, 0, 0, 0.04);
		}

		.po-so-card-title {
			font-weight: 600;
			color: #101828;
			margin-bottom: 12px;
		}

		.po-so-card-wide {
			grid-column: span 2;
		}

		.po-so-chart {
			min-height: 260px;
		}

		.po-so-table-card {
			margin-bottom: 10px;
		}

		.po-so-table {
			margin-bottom: 0;
			background: #ffffff;
			border-collapse: separate;
			border-spacing: 0;
			border-radius: 12px;
			overflow: hidden;
		}

		.po-so-table thead th {
			background: #f4f7fb;
			color: #1f2937;
			font-weight: 600;
			border-bottom: 1px solid #e5e7eb;
			position: sticky;
			top: 0;
			z-index: 1;
		}

		.po-so-table tbody tr:nth-child(even) {
			background: #fbfdff;
		}

		.po-so-table tbody tr:hover {
			background: #eef4ff;
		}

		.po-so-table td,
		.po-so-table th {
			border-top: 0;
			padding: 10px 12px;
			vertical-align: middle;
		}

		.po-so-table td:first-child {
			font-weight: 600;
			color: #0f172a;
		}

		.po-so-table tfoot td {
			background: #f0f4f8;
			border-top: 1px solid #e5e7eb;
			font-weight: 600;
			color: #0f172a;
		}

		.po-so-total-label {
			text-transform: uppercase;
			letter-spacing: 0.5px;
			font-size: 12px;
		}

		.po-so-badge {
			display: inline-block;
			padding: 4px 10px;
			border-radius: 999px;
			background: #eef2ff;
		}

		.is-negative .po-so-badge {
			background: #ffe4e6;
			color: #9f1239;
		}

		.is-positive .po-so-badge {
			background: #ecfdf3;
			color: #166534;
		}

		.po-so-ratio {
			display: flex;
			flex-direction: column;
			align-items: flex-end;
			gap: 6px;
		}

		.po-so-ratio-bar {
			width: 100%;
			height: 6px;
			background: #e5e7eb;
			border-radius: 999px;
			overflow: hidden;
		}

		.po-so-ratio-fill {
			height: 100%;
			background: linear-gradient(90deg, #0F8B8D, #F2A65A);
		}
		}

		@media (max-width: 768px) {
			.po-so-card-wide {
				grid-column: span 1;
			}
		}
	`;

	if (!document.getElementById('po-so-profitability-style')) {
		var style = document.createElement('style');
		style.id = 'po-so-profitability-style';
		style.textContent = css;
		document.head.appendChild(style);
	}
}
