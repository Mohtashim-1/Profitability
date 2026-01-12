frappe.pages['sales-order-outstand'].on_page_load = function(wrapper) {
	var page = frappe.ui.make_app_page({
		parent: wrapper,
		title: 'Sales Order Outstanding',
		single_column: true
	});

	var dashboard = new SalesOrderOutstandingDashboard(page);
	dashboard.init();
};

function SalesOrderOutstandingDashboard(page) {
	this.page = page;
	this.container = null;
	this.currency = null;
}

SalesOrderOutstandingDashboard.prototype.init = function() {
	add_inline_css();
	this.setup_filters();
	this.render_layout();
	this.refresh();
};

SalesOrderOutstandingDashboard.prototype.setup_filters = function() {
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
		label: 'Customer',
		fieldname: 'customer',
		options: 'Customer'
	});

	this.page.add_field({
		fieldtype: 'Link',
		label: 'Sales Order',
		fieldname: 'sales_order',
		options: 'Sales Order'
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

SalesOrderOutstandingDashboard.prototype.render_layout = function() {
	this.container = $(`
		<div class="so-outstanding">
			<div class="so-outstanding-hero">
				<div class="so-outstanding-title">Sales Order Outstanding</div>
				<div class="so-outstanding-subtitle">Track billed vs outstanding balances while projects are in progress.</div>
			</div>
			<div class="so-outstanding-kpis"></div>
			<div class="so-outstanding-card">
				<div class="so-outstanding-card-title">Outstanding Sales Orders</div>
				<div class="so-outstanding-table"></div>
			</div>
		</div>
	`).appendTo(this.page.main);
};

SalesOrderOutstandingDashboard.prototype.refresh = function() {
	var company = this.page.fields_dict.company.get_value();
	if (!company) {
		frappe.msgprint('Please select a company to load outstanding sales orders.');
		return;
	}

	this.set_loading(true);

	var request = frappe.call({
		method: 'profitability.profitability.page.sales_order_outstand.sales_order_outstand.get_sales_order_outstanding',
		args: this.get_filters(),
		callback: (response) => {
			var data = response.message || {};
			this.currency = data.currency || null;
			this.render_kpis(data.summary || {});
			this.render_table(data.rows || []);
		}
	});

	request.always(() => {
		this.set_loading(false);
	});
};

SalesOrderOutstandingDashboard.prototype.get_filters = function() {
	return {
		company: this.page.fields_dict.company.get_value(),
		from_date: this.page.fields_dict.from_date.get_value(),
		to_date: this.page.fields_dict.to_date.get_value(),
		customer: this.page.fields_dict.customer.get_value(),
		sales_order: this.page.fields_dict.sales_order.get_value()
	};
};

SalesOrderOutstandingDashboard.prototype.set_loading = function(is_loading) {
	if (is_loading) {
		this.container.addClass('is-loading');
	} else {
		this.container.removeClass('is-loading');
	}
};

SalesOrderOutstandingDashboard.prototype.render_kpis = function(summary) {
	var kpi_container = this.container.find('.so-outstanding-kpis');
	var kpis = [
		{ label: 'Sales Orders', value: summary.count || 0 },
		{ label: 'Total SO Amount', value: this.format_currency(summary.so_amount) },
		{ label: 'Total Billed', value: this.format_currency(summary.billed_amount) },
		{ label: 'Total Outstanding', value: this.format_currency(summary.outstanding_amount) }
	];

	var kpi_html = kpis.map((kpi) => `
		<div class="so-outstanding-kpi">
			<div class="so-outstanding-kpi-label">${frappe.utils.escape_html(kpi.label)}</div>
			<div class="so-outstanding-kpi-value">${kpi.value}</div>
		</div>
	`).join('');

	kpi_container.html(kpi_html);
};

SalesOrderOutstandingDashboard.prototype.render_table = function(rows) {
	var table_container = this.container.find('.so-outstanding-table');

	if (!rows.length) {
		table_container.html('<div class="text-muted text-center">No outstanding sales orders for the selected filters.</div>');
		return;
	}

	var table_html = `
		<div class="table-responsive">
			<table class="table table-hover so-outstanding-table">
				<thead>
					<tr>
						<th>Date</th>
						<th>Sales Order</th>
						<th>Customer</th>
						<th>Project</th>
						<th class="text-right">Aging (Days)</th>
						<th class="text-right">SO Amount</th>
						<th class="text-right">Billed Amount</th>
						<th class="text-right">Outstanding</th>
						<th class="text-right">Billed %</th>
					</tr>
				</thead>
				<tbody>
					${rows.map((row) => `
						<tr>
							<td>${frappe.datetime.str_to_user(row.transaction_date || '')}</td>
							<td>${this.render_sales_order_link(row.sales_order)}</td>
							<td>${frappe.utils.escape_html(row.customer || '')}</td>
							<td>${frappe.utils.escape_html(row.project || '')}</td>
							<td class="text-right">${row.aging_days || 0}</td>
							<td class="text-right">${this.format_currency(row.so_amount)}</td>
							<td class="text-right">${this.format_currency(row.billed_amount)}</td>
							<td class="text-right">
								<span class="so-outstanding-pill">${this.format_currency(row.outstanding_amount)}</span>
							</td>
							<td class="text-right">${this.format_ratio(row.per_billed)}</td>
						</tr>
					`).join('')}
				</tbody>
			</table>
		</div>
	`;

	table_container.html(table_html);
};

SalesOrderOutstandingDashboard.prototype.format_currency = function(value) {
	if (value === null || value === undefined) {
		return '-';
	}
	if (this.currency) {
		return format_currency(value, this.currency);
	}
	return format_currency(value);
};

SalesOrderOutstandingDashboard.prototype.format_ratio = function(value) {
	var ratio = flt(value) || 0;
	return ratio.toFixed(1) + '%';
};

SalesOrderOutstandingDashboard.prototype.render_sales_order_link = function(sales_order) {
	if (!sales_order) {
		return '';
	}
	var url = frappe.utils.get_form_link('Sales Order', sales_order);
	var label = frappe.utils.escape_html(sales_order);
	return `<a href="${url}" class="so-outstanding-link">${label}</a>`;
};

function add_inline_css() {
	var css = `
		.so-outstanding {
			padding: 20px;
		}

		.so-outstanding.is-loading {
			opacity: 0.6;
			pointer-events: none;
		}

		.so-outstanding-hero {
			background: linear-gradient(120deg, #4A3C8C, #1E88E5);
			border-radius: 14px;
			color: #ffffff;
			padding: 18px 22px;
			margin-bottom: 18px;
			box-shadow: 0 8px 18px rgba(30, 136, 229, 0.25);
		}

		.so-outstanding-title {
			font-size: 20px;
			font-weight: 600;
		}

		.so-outstanding-subtitle {
			font-size: 13px;
			opacity: 0.9;
			margin-top: 4px;
		}

		.so-outstanding-kpis {
			display: grid;
			grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
			gap: 12px;
			margin-bottom: 18px;
		}

		.so-outstanding-kpi {
			background: #ffffff;
			border: 1px solid #e7e7e7;
			border-radius: 12px;
			padding: 12px 14px;
			box-shadow: 0 4px 10px rgba(0, 0, 0, 0.04);
		}

		.so-outstanding-kpi-label {
			text-transform: uppercase;
			letter-spacing: 0.6px;
			font-size: 11px;
			color: #667085;
		}

		.so-outstanding-kpi-value {
			font-size: 18px;
			font-weight: 600;
			color: #1f2937;
			margin-top: 6px;
		}

		.so-outstanding-card {
			background: #ffffff;
			border: 1px solid #e7e7e7;
			border-radius: 12px;
			padding: 14px 16px;
			box-shadow: 0 4px 12px rgba(0, 0, 0, 0.04);
		}

		.so-outstanding-card-title {
			font-weight: 600;
			color: #101828;
			margin-bottom: 12px;
		}

		.so-outstanding-table {
			margin-bottom: 0;
			background: #ffffff;
		}

		.so-outstanding-table thead th {
			background: #f4f7fb;
			color: #1f2937;
			font-weight: 600;
			border-bottom: 1px solid #e5e7eb;
			position: sticky;
			top: 0;
			z-index: 1;
		}

		.so-outstanding-table tbody tr:nth-child(even) {
			background: #fbfdff;
		}

		.so-outstanding-table tbody tr:hover {
			background: #eef4ff;
		}

		.so-outstanding-table td,
		.so-outstanding-table th {
			border-top: 0;
			padding: 10px 12px;
			vertical-align: middle;
		}

		.so-outstanding-table td:first-child {
			font-weight: 600;
			color: #0f172a;
		}

		.so-outstanding-link {
			color: #1d4ed8;
			text-decoration: none;
			font-weight: 600;
		}

		.so-outstanding-link:hover {
			text-decoration: underline;
		}

		.so-outstanding-pill {
			display: inline-block;
			padding: 4px 10px;
			border-radius: 999px;
			background: #fff7ed;
			color: #9a3412;
			font-weight: 600;
		}
	`;

	if (!document.getElementById('sales-order-outstanding-style')) {
		var style = document.createElement('style');
		style.id = 'sales-order-outstanding-style';
		style.textContent = css;
		document.head.appendChild(style);
	}
}
