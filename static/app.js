$(function () {
    var loggedIn = false;
    var role = '';
    var deviceName = '';
    var servers = {};

    var pendingName = '';
    var pendingRun = null;
    var pendingNeedsSuper = false;
    var modal = null;

    function el(id) { return document.getElementById(id); }

    function showMessage(text, kind) {
        var $m = $('#actionMsg');
        if (!text) { $m.hide().text(''); return; }
        $m.removeClass('text-danger text-success text-muted')
          .addClass(kind === 'error' ? 'text-danger' : (kind === 'ok' ? 'text-success' : 'text-muted'))
          .text(text).show();
    }

    function applyAuthState() {
        if (loggedIn && role) {
            var who = role === 'super'
                ? 'Super admin: every device can be controlled'
                : 'Device password accepted, you can control: ' + deviceName;
            $('#whoami').html(who + ' &middot; <a href="#" id="logoutBtn">sign out</a>').show();
            $('#addBtn').show();
        } else {
            $('#whoami').hide().empty();
            $('#addBtn').hide();
        }
    }

    function canControl(name) {
        if (role === 'super') { return true; }
        if (role === 'device' && deviceName === name) { return true; }
        return false;
    }

    function statusRowClass(status) {
        var s = (status || '').toString().toLowerCase();
        if (s.indexOf('on') >= 0 && s.indexOf('off') < 0) { return 'table-success'; }
        if (s.indexOf('off') >= 0) { return 'table-danger'; }
        return 'table-warning';
    }

    function updateServerStatus(name, status) {
        var $t = $('#serversTable');
        if (!$t.length) { return; }
        $t.bootstrapTable('updateByUniqueId', { id: name, row: { status: status } });
        $t.bootstrapTable('updateByUniqueId', { id: name, row: { _rowClass: statusRowClass(status) } });
    }

    function refreshStatus(name) {
        $.getJSON('/api/status/' + encodeURIComponent(name), function (resp) {
            updateServerStatus(name, resp.status);
        }).fail(function () {
            updateServerStatus(name, 'unknown');
        });
    }

    function refreshAllStatuses() {
        $.each(servers, function (name) { refreshStatus(name); });
    }

    function loadServers() {
        return $.getJSON('/api/servers', function (data) {
            loggedIn = !!data.authenticated;
            role = data.role || '';
            deviceName = data.device || '';
            servers = data.servers || {};
            applyAuthState();
            renderTable(servers);
            refreshAllStatuses();
        });
    }

    function renderTable(list) {
        if ($.isEmptyObject(list)) {
            $('#serversContainer').html('<p>No servers configured.</p>');
            return;
        }
        var rows = [];
        $.each(list, function (name, info) {
            rows.push({
                name: name,
                host: info.host,
                status: 'loading...',
                _rowClass: 'table-warning'
            });
        });
        var columns = [
            { field: 'name', title: 'Name', sortable: true, uniqueId: true },
            { field: 'host', title: 'Host', sortable: true },
            { field: 'status', title: 'Status', sortable: true },
            {
                field: 'actions',
                title: 'Actions',
                formatter: function (value, row) {
                    return '<button class="btn btn-sm btn-success powerBtn" data-name="' + row.name + '" data-action="on">On</button> '
                         + '<button class="btn btn-sm btn-danger powerBtn" data-name="' + row.name + '" data-action="off">Off</button> '
                         + '<button class="btn btn-sm btn-outline-secondary powerBtn" data-name="' + row.name + '" data-action="reset">Reset</button>';
                }
            }
        ];
        $('#serversContainer').html('<div class="table-responsive"><table id="serversTable"></table></div>');
        $('#serversTable').bootstrapTable({
            data: rows,
            columns: columns,
            search: true,
            pagination: true,
            pageSize: 10,
            uniqueId: 'name',
            rowStyle: function (row) { return { classes: row._rowClass || '' }; }
        });
    }

    function runPower(name, action) {
        showMessage('Sending "' + action + '" to ' + name + ' ...', 'muted');
        $.ajax({ url: '/api/power/' + encodeURIComponent(name) + '/' + action, method: 'POST' })
            .done(function (resp) {
                var text = (resp && resp.result) ? resp.result : 'ok';
                showMessage(name + ': ' + text, 'ok');
                setTimeout(function () { refreshStatus(name); }, 800);
            })
            .fail(function (xhr) {
                var err = (xhr.responseJSON && xhr.responseJSON.error) || ('HTTP ' + xhr.status);
                if (xhr.status === 401) {
                    showMessage('Session expired, please enter the password again.', 'error');
                    askPassword(name, function () { runPower(name, action); });
                } else if (xhr.status === 403) {
                    showMessage('This password cannot control ' + name + '.', 'error');
                } else {
                    showMessage(name + ': ' + err, 'error');
                }
            });
    }

    function askPassword(name, onOk, needsSuper) {
        pendingName = name;
        pendingRun = onOk || null;
        pendingNeedsSuper = !!needsSuper;
        $('#pwError').hide().text('');
        $('#pwInput').val('');
        $('#pwModalTarget').text(pendingNeedsSuper
            ? 'Super admin password required'
            : 'Device: ' + name + (servers[name] ? '  (' + servers[name].host + ')' : ''));
        if (!modal) { modal = new bootstrap.Modal(el('pwModal')); }
        modal.show();
        setTimeout(function () { $('#pwInput').trigger('focus'); }, 350);
    }

    function submitPassword() {
        var pw = $('#pwInput').val();
        if (!pw) {
            $('#pwError').text('Please enter a password.').show();
            return;
        }
        $('#pwOk').prop('disabled', true);
        $.ajax({
            url: '/api/login',
            method: 'POST',
            contentType: 'application/json',
            data: JSON.stringify({ password: pw })
        }).done(function (resp) {
            loggedIn = true;
            role = (resp && resp.role) || '';
            deviceName = (resp && resp.device) || '';
            applyAuthState();
            if (pendingNeedsSuper) {
                if (role !== 'super') {
                    $('#pwError').text('A device password cannot add or remove servers.').show();
                    return;
                }
            } else if (!canControl(pendingName)) {
                var owner = role === 'device' ? deviceName : '';
                $('#pwError').text(owner
                    ? 'This password only unlocks ' + owner + ', not ' + pendingName + '.'
                    : 'This password cannot control ' + pendingName + '.').show();
                return;
            }
            if (modal) { modal.hide(); }
            var fn = pendingRun;
            pendingRun = null;
            if (fn) { fn(); }
        }).fail(function (xhr) {
            $('#pwError').text(xhr.status === 401 ? 'Wrong password.' : 'Login failed.').show();
        }).always(function () {
            $('#pwOk').prop('disabled', false);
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

    $('#addBtn').click(function () {
        if (role === 'super') { showAddForm(); return; }
        askPassword('(new server)', function () { showAddForm(); }, true);
    });

    $('#refreshBtn').click(function () {
        showMessage('', null);
        loadServers();
    });

    $('#pwOk').click(submitPassword);
    $('#pwInput').on('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); submitPassword(); }
    });

    $(document).on('click', '#logoutBtn', function (e) {
        e.preventDefault();
        $.post('/api/logout', function () {
            loggedIn = false; role = ''; deviceName = '';
            applyAuthState();
            showMessage('Signed out.', 'muted');
        });
    });

    $('#formContainer').on('click', '#cancelBtn', function () {
        $('#formContainer').hide().empty();
    });

    $('#formContainer').on('click', '#saveBtn', function () {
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
        }).done(function () {
            $('#formContainer').hide().empty();
            showMessage('Server added.', 'ok');
            loadServers();
        }).fail(function (xhr) {
            var err = (xhr.responseJSON && xhr.responseJSON.error) || ('HTTP ' + xhr.status);
            showMessage('Add failed: ' + err, 'error');
        });
    });

    $('#serversContainer').on('click', '.powerBtn', function () {
        var name = $(this).data('name');
        var action = $(this).data('action');
        if (canControl(name)) {
            runPower(name, action);
        } else {
            askPassword(name, function () { runPower(name, action); });
        }
    });

    loadServers();
});