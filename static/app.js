$(function() {
    var loggedIn = false;
    var role = '';
    var deviceName = '';

    function applyAuthState() {
        if (loggedIn) {
            $('#loginPanel').hide();
            $('#addBtn').toggle(role === 'super');
            var who = role === 'super' ? 'Signed in as super admin (all devices)' : ('Signed in for device: ' + deviceName);
            $('#whoami').text(who).show();
        } else {
            $('#addBtn').hide();
            $('#whoami').hide();
        }
    }

    // check whether session already logged in
    function checkAuth() {
        $.getJSON('/api/auth', function(resp) {
            loggedIn = !!resp.logged_in;
            role = resp.role || '';
            deviceName = resp.device || '';
            applyAuthState();
            loadServers();
        }).fail(function(){
            loadServers();
        });
    }

    function loadServers() {
        $.getJSON('/api/servers', function(data) {
            loggedIn = !!data.authenticated;
            role = data.role || '';
            deviceName = data.device || '';
            renderTable(data.servers, {});
            if (!loggedIn) { return; }
            // load the status of every device this session may control
            $.each(data.servers, function(name, info) {
                if (!info.controllable) { return; }
                $.getJSON('/api/status/' + encodeURIComponent(name), function(resp) {
                    updateServerStatus(name, resp.status);
                });
            });
        });
    }
    function updateServerStatus(name, status) {
        // update underlying table data via bootstrap-table API
        $('#serversTable').bootstrapTable('updateByUniqueId', {
            id: name,
            row: { status: status }
        });
        var s = (status || '').toString().toLowerCase();
        var rowClass = s.indexOf('on') >= 0 ? 'table-success' : (s.indexOf('off') >= 0 ? 'table-danger' : 'table-warning');
        $('#serversTable').bootstrapTable('updateByUniqueId', {
            id: name,
            row: { _rowClass: rowClass }
        });
    }
    function renderTable(servers, statuses) {
        if ($.isEmptyObject(servers)) {
            $('#serversContainer').html('<p>No servers configured.</p>');
            return;
        }
        // transform servers map into array of rows
        var rows = [];
        $.each(servers, function(name, info) {
            var controllable = !!info.controllable;
            rows.push({
                name: name,
                host: info.host,
                status: statuses[name] || (controllable ? 'loading...' : '-'),
                controllable: controllable,
                _rowClass: 'table-secondary'
            });
        });
        // column definitions for bootstrap-table
        var columns = [
            { field: 'name', title: 'Name', sortable: true, uniqueId: true },
            { field: 'host', title: 'Host', sortable: true },
            { field: 'status', title: 'Status', sortable: true }
        ];
        if (loggedIn) {
            columns.push({
                field: 'actions',
                title: 'Actions',
                formatter: function(value, row) {
                    if (!row.controllable) {
                        return '<span class="text-muted">-</span>';
                    }
                    return '<button class="btn btn-sm btn-success powerBtn" data-name="' + row.name + '" data-action="on">On</button> '
                         + '<button class="btn btn-sm btn-danger powerBtn" data-name="' + row.name + '" data-action="off">Off</button>';
                }
            });
        }
        $('#serversContainer').html('<div class="table-responsive"><table id="serversTable"></table></div>');
        $('#serversTable').bootstrapTable({
            data: rows,
            columns: columns,
            search: true,
            pagination: true,
            uniqueId: 'name',
            rowStyle: function(row, index) {
                return { classes: row._rowClass || '' };
            }
        });
    }
    function showAddForm() {
        var form = '<div class="card p-3"><h4>Add Server</h4>' +
                   '<div class="mb-3"><label>Name</label><input id="sname" class="form-control"></div>' +
                   '<div class="mb-3"><label>Host</label><input id="shost" class="form-control"></div>' +
                   '<div class="mb-3"><label>User</label><input id="suser" class="form-control"></div>' +
                   '<div class="mb-3"><label>Password</label><input id="spass" type="password" class="form-control"></div>' +
                   '<button id="saveBtn" class="btn btn-primary">Save</button> ' +
                   '<button id="cancelBtn" class="btn btn-secondary">Cancel</button></div>';
        $('#formContainer').html(form).show();
    }
    $('#addBtn').click(function() {
        showAddForm();
    });

    // login logic
    $('#loginBtn').click(function() {
        var pw = $('#loginPass').val();
        $.ajax({
            url: '/api/login',
            method: 'POST',
            contentType: 'application/json',
            data: JSON.stringify({password: pw})
        }).done(function(resp) {
            loggedIn = true;
            role = (resp && resp.role) || '';
            deviceName = (resp && resp.device) || '';
            $('#loginError').hide();
            applyAuthState();
            loadServers();
        }).fail(function() {
            $('#loginError').show();
        });
    });
    $('#formContainer').on('click', '#cancelBtn', function() {
        $('#formContainer').hide().empty();
    });
    $('#formContainer').on('click', '#saveBtn', function() {
        var payload = {
            name: $('#sname').val(),
            host: $('#shost').val(),
            user: $('#suser').val(),
            password: $('#spass').val()
        };
        $.ajax({
            url: '/api/servers',
            method: 'POST',
            contentType: 'application/json',
            data: JSON.stringify(payload)
        }).done(function() {
            $('#formContainer').hide().empty();
            loadServers();
        });
    });
    $('#serversContainer').on('click', '.powerBtn', function() {
        var name = $(this).data('name');
        var action = $(this).data('action');
        $.post('/api/power/' + encodeURIComponent(name) + '/' + action, function() {
            loadServers();
        });
    });
    $('#serversContainer').on('click', '.removeBtn', function() {
        var name = $(this).data('name');
        $.ajax({url: '/api/servers/' + encodeURIComponent(name), method: 'DELETE'})
          .done(loadServers);
    });
    checkAuth();
});