// can i has a cookie
const CookieCloud = {
	// Configuration
	apiBase: 'https://api.nullweb.org',
	username: localStorage.getItem('CookieCloudUsername') || null,

	revision: null,
	exists: false,

	ready: false,
	startupChecked: false,
	loadingCloud: false,

	uploading: false,
	pendingSave: null,
	uploadTimer: null,

	initialized: false,
	menuInstalled: false,

	// User interface state
	ui: {
		status: 'Not logged in.',
		conflict: null
	},

	// API communication (uses HttpOnly session cookie)
	async request(endpoint, options = {}) {
		console.log('[Cookie Cloud] API request:', endpoint);

		const response = await fetch(this.apiBase + endpoint, {
			...options,
			credentials: 'include',
			headers: {
				...(options.body ? { 'Content-Type': 'application/json' } : {}),
				...options.headers
			}
		});

		const data = await response.json().catch(() => ({}));

		if (response.status === 401) {
			this.username = null;
			this.ready = false;
			localStorage.removeItem('CookieCloudUsername');
			this.ui.status = 'Session expired. Please log in.';
			throw new Error('Authentication required. Please log in.');
		}

		if (response.status === 403) {
			throw new Error(data.msg || 'Account banned or access denied.');
		}

		if (!response.ok) {
			const error = new Error(data.msg || data.error || 'API request failed.');
			error.status = response.status;
			error.data = data;
			throw error;
		}

		return data;
	},

	// Save version conversion
	convertSaveVersion(saveData, version) {
		if (typeof saveData !== 'string' || !saveData.length) {
			throw new Error('Invalid save data.');
		}

		const unescaped = unescape(saveData);
		const base64 = unescaped.split('!END!')[0];

		if (!base64) {
			throw new Error('Invalid save encoding.');
		}

		const binary = atob(base64);
		const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
		const decoded = new TextDecoder('utf-8').decode(bytes);

		const separator = decoded.indexOf('|');
		if (separator === -1) {
			throw new Error('Invalid save structure.');
		}

		const updated = version + decoded.slice(separator);
		const encodedBytes = new TextEncoder().encode(updated);

		let encodedBinary = '';
		for (let i = 0; i < encodedBytes.length; i += 0x8000) {
			encodedBinary += String.fromCharCode(...encodedBytes.subarray(i, i + 0x8000));
		}

		const encoded = btoa(encodedBinary);
		return escape(encoded + '!END!');
	},

	// Notifications
	notify(title, message, icon = [2, 3]) {
		if (typeof Game.Notify === 'function') {
			Game.Notify(title, message, icon);
		}
		console.log('[Cookie Cloud] ' + title + ': ' + message);
	},

	// Login via /auth/login
	async login(username, password) {
		username = username.trim();
		if (!username || !password) {
			throw new Error('Username and password are required.');
		}

		clearTimeout(this.uploadTimer);
		this.uploadTimer = null;
		this.pendingSave = null;
		this.ready = false;
		this.startupChecked = false;
		this.revision = null;
		this.exists = false;

		const data = await this.request('/auth/login', {
			method: 'POST',
			body: JSON.stringify({ username, password })
		});

		this.username = data.username || username;
		localStorage.setItem('CookieCloudUsername', this.username);
		this.ui.status = 'Logged in as ' + this.username;

		this.notify('Cookie Cloud', 'Logged in as ' + this.username + '!');
		await this.startupSync();
	},

	// Logout via /auth/logout
	async logout() {
		clearTimeout(this.uploadTimer);
		this.uploadTimer = null;
		this.pendingSave = null;

		try {
			await fetch(this.apiBase + '/auth/logout', {
				method: 'POST',
				credentials: 'include'
			});
		} catch {
			// Clear local state even if offline
		}

		this.username = null;
		this.revision = null;
		this.exists = false;
		this.ready = false;
		this.startupChecked = false;

		localStorage.removeItem('CookieCloudUsername');
		this.ui.status = 'Logged out.';

		this.notify('Cookie Cloud', 'Logged out successfully.');
	},

	// Get cloud status
	async refreshStatus() {
		const status = await this.request('/cookie/status');
		this.exists = status.exists;
		this.revision = status.revision;
		return status;
	},

	// Get local save
	getLocalSave() {
		const save = Game.WriteSave(1);
		if (typeof save !== 'string' || !save.length) {
			throw new Error('Cookie Clicker produced an invalid save.');
		}
		// Steam 2.053 -> Cloud 2.058
		return this.convertSaveVersion(save, '2.058');
	},

	// Upload save
	async uploadSnapshot(saveData, expectedRevision) {
		return await this.request('/cookie/save', {
			method: 'PUT',
			body: JSON.stringify({ saveData, expectedRevision })
		});
	},

	// Load cloud save
	async loadCloudSave(saveData, revision) {
		this.loadingCloud = true;
		try {
			// Cloud 2.058 -> Steam 2.053
			saveData = this.convertSaveVersion(saveData, '2.053');
			Game.LoadSave(saveData);
		} finally {
			this.loadingCloud = false;
		}
		this.revision = revision;
		this.exists = true;
	},

	// Initial synchronization
	async startupSync() {
		console.log('[Cookie Cloud] startupSync called');
		if (this.startupChecked) return;

		this.startupChecked = true;
		this.ui.status = 'Synchronizing...';

		try {
			// Verify active cookie session & fetch username
			const me = await this.request('/cookie/me');
			this.username = me.username;
			localStorage.setItem('CookieCloudUsername', this.username);

			const status = await this.refreshStatus();

			if (status.exists) {
				console.log('[Cookie Cloud] Cloud save found.');
				const cloud = await this.request('/cookie/save');
				const rawSave = cloud.saveData ?? cloud.save_data;

				await this.loadCloudSave(rawSave, cloud.revision);
				this.notify('Cookie Cloud', 'Cloud save loaded successfully!');
			} else {
				console.log('[Cookie Cloud] No cloud save found.');
				const localSave = this.getLocalSave();
				const result = await this.uploadSnapshot(localSave, 0);

				this.revision = result.revision ?? 1;
				this.exists = true;
				this.notify('Cookie Cloud', 'Cloud save created successfully!');
			}

			this.ready = true;
			this.ui.status = `Connected (${this.username}) • Revision ${this.revision}`;
		} catch (error) {
			console.error('[Cookie Cloud] Startup synchronization failed:', error);
			this.ready = false;
			this.ui.status = error.message;

			if (this.username) {
				this.notify('Cookie Cloud', 'Synchronization failed: ' + error.message, [3, 5]);
			}
		}

		if (Game.onMenu === 'prefs') Game.UpdateMenu();
	},

	// Schedule upload
	scheduleUpload() {
		if (!this.ready || this.loadingCloud) return;

		this.pendingSave = this.getLocalSave();
		clearTimeout(this.uploadTimer);

		this.uploadTimer = setTimeout(() => {
			this.uploadTimer = null;
			this.processQueue();
		}, 2000);
	},

	// Upload queue
	async processQueue() {
		if (this.uploading || !this.ready) return;
		this.uploading = true;

		try {
			while (this.pendingSave !== null && this.ready) {
				const saveData = this.pendingSave;
				this.pendingSave = null;

				if (this.revision === null) {
					await this.refreshStatus();
				}

				try {
					const expected = this.revision;
					const result = await this.uploadSnapshot(saveData, expected);

					this.revision = result.revision ?? (expected + 1);
					this.exists = true;
					this.ui.status = `Connected (${this.username}) • Revision ${this.revision}`;

					console.log('[Cookie Cloud] Uploaded revision', this.revision);
				} catch (error) {
					if (error.status === 409) {
						await this.resolveConflict(saveData);
					} else {
						throw error;
					}
				}
			}
		} catch (error) {
			console.error('[Cookie Cloud] Upload failed:', error);
			this.ui.status = 'Upload failed: ' + error.message;
			this.notify('Cookie Cloud', 'Upload failed: ' + error.message, [3, 5]);
		} finally {
			this.uploading = false;
			if (this.pendingSave !== null && this.ready) {
				this.processQueue();
			}
		}
	},

	// Revision conflicts
	async resolveConflict(localSave) {
		console.warn('[Cookie Cloud] Revision conflict detected.');

		const cloud = await this.request('/cookie/save');
		const rawSave = cloud.saveData ?? cloud.save_data;

		this.ui.conflict = {
			localSave,
			cloudSave: rawSave,
			cloudRevision: cloud.revision
		};

		this.ui.status = 'Save conflict requires attention.';
		this.showConflictDialog();
	},

	// Conflict dialog
	showConflictDialog() {
		const conflict = this.ui.conflict;
		if (!conflict) return;

		const existing = document.getElementById('cookieCloudConflict');
		if (existing) existing.remove();

		const dialog = document.createElement('div');
		dialog.id = 'cookieCloudConflict';
		dialog.style.cssText = `
			position:fixed;
			inset:0;
			z-index:1000000;
			background:rgba(0,0,0,.8);
			display:flex;
			align-items:center;
			justify-content:center;
		`;

		dialog.innerHTML = `
			<div style="
				background:#222;
				color:white;
				padding:24px;
				border:2px solid #777;
				border-radius:8px;
				width:360px;
				max-width:90%;
				font-family:Arial,sans-serif;
				box-shadow:0 5px 30px #000;
			">
				<h2 style="margin-top:0">Cookie Cloud Conflict</h2>
				<p>Your cloud save is newer than your local save.</p>
				<p>Cloud revision: <strong>${conflict.cloudRevision}</strong></p>
				<p>Choose which save to keep:</p>
				<button id="cookieCloudOverwrite" style="width:100%;padding:12px;margin:5px 0;cursor:pointer;">
					Overwrite Cloud
				</button>
				<button id="cookieCloudDownload" style="width:100%;padding:12px;margin:5px 0;cursor:pointer;">
					Load Cloud
				</button>
			</div>
		`;

		document.body.appendChild(dialog);

		document.getElementById('cookieCloudOverwrite').onclick = async () => {
			try {
				const result = await this.uploadSnapshot(conflict.localSave, conflict.cloudRevision);
				this.revision = result.revision ?? (conflict.cloudRevision + 1);
				this.exists = true;
				this.ui.conflict = null;
				dialog.remove();

				this.ui.status = `Connected (${this.username}) • Revision ${this.revision}`;
				this.notify('Cookie Cloud', 'Cloud save overwritten successfully!');
			} catch (error) {
				console.error(error);
				this.notify('Cookie Cloud', 'Could not overwrite cloud save: ' + error.message, [3, 5]);
			}
		};

		document.getElementById('cookieCloudDownload').onclick = async () => {
			try {
				this.pendingSave = null;
				await this.loadCloudSave(conflict.cloudSave, conflict.cloudRevision);
				this.ui.conflict = null;
				dialog.remove();

				this.ui.status = `Connected (${this.username}) • Revision ${this.revision}`;
				this.notify('Cookie Cloud', 'Cloud save loaded successfully!');
			} catch (error) {
				console.error(error);
				this.notify('Cookie Cloud', 'Could not load cloud save: ' + error.message, [3, 5]);
			}
		};
	},

	// Install save hooks
	installHooks() {
		const originalWriteSave = Game.WriteSave;
		Game.WriteSave = function (type) {
			const result = originalWriteSave.apply(this, arguments);
			if (typeof type === 'undefined') {
				CookieCloud.scheduleUpload();
			}
			return result;
		};

		const originalLoadSave = Game.LoadSave;
		Game.LoadSave = function (data, ignoreVersionIssues) {
			const waitingForSteamSave =
				typeof data === 'undefined' &&
				typeof App !== 'undefined' &&
				App;

			const result = originalLoadSave.apply(this, arguments);

			if (!CookieCloud.loadingCloud && !CookieCloud.startupChecked && !waitingForSteamSave) {
				setTimeout(() => CookieCloud.startupSync(), 0);
			}
			return result;
		};
	},

	// Custom Login / Account Settings Menu
	installMenu() {
		if (this.menuInstalled) return;
		this.menuInstalled = true;

		const originalUpdateMenu = Game.UpdateMenu;
		Game.UpdateMenu = function () {
			originalUpdateMenu.apply(this, arguments);

			if (Game.onMenu !== 'prefs') return;
			const anchor = document.getElementById('menu');
			if (!anchor) return;

			const section = document.createElement('div');
			section.className = 'subsection';
			section.id = 'cookieCloudSettings';

			if (CookieCloud.username) {
				section.innerHTML = `
					<div class="title">Cookie Cloud</div>
					<div class="listing">
						<div class="note">Signed in to Nullweb Cookie Cloud as <strong>${CookieCloud.username}</strong>.</div>
					</div>
					<div class="listing">
						<button class="smallFancyButton" id="cookieCloudSyncNow">Sync Now</button>
						<button class="smallFancyButton" id="cookieCloudLogout">Logout</button>
					</div>
					<div class="listing">
						<strong>Status:</strong> <span id="cookieCloudStatus"></span>
					</div>
				`;
				anchor.appendChild(section);

				const status = document.getElementById('cookieCloudStatus');
				status.textContent = CookieCloud.ui.status;

				document.getElementById('cookieCloudSyncNow').onclick = () => {
					CookieCloud.scheduleUpload();
					status.textContent = 'Sync queued...';
				};

				document.getElementById('cookieCloudLogout').onclick = async () => {
					status.textContent = 'Logging out...';
					await CookieCloud.logout();
					Game.UpdateMenu();
				};
			} else {
				section.innerHTML = `
					<div class="title">Cookie Cloud</div>
					<div class="listing">
						<div class="note">Log in with your Nullweb account to sync your Cookie Clicker save.</div>
					</div>
					<div class="listing">
						<strong>Username</strong><br>
						<input id="cookieCloudUsername" type="text" placeholder="Username" style="width:80%;">
					</div>
					<div class="listing">
						<strong>Password</strong><br>
						<input id="cookieCloudPassword" type="password" placeholder="Password" style="width:80%;">
					</div>
					<div class="listing">
						<button class="smallFancyButton" id="cookieCloudLogin">Login</button>
					</div>
					<div class="listing">
						<strong>Status:</strong> <span id="cookieCloudStatus"></span>
					</div>
				`;
				anchor.appendChild(section);

				const userInput = document.getElementById('cookieCloudUsername');
				const passInput = document.getElementById('cookieCloudPassword');
				const status = document.getElementById('cookieCloudStatus');
				status.textContent = CookieCloud.ui.status;

				const doLogin = async () => {
					try {
						status.textContent = 'Logging in...';
						await CookieCloud.login(userInput.value, passInput.value);
						Game.UpdateMenu();
					} catch (error) {
						console.error('[Cookie Cloud] Login failed:', error);
						status.textContent = 'Login failed: ' + error.message;
					}
				};

				document.getElementById('cookieCloudLogin').onclick = doLogin;
				passInput.addEventListener('keypress', (e) => {
					if (e.key === 'Enter') doLogin();
				});
			}
		};
	},

	// Mod initialization
	async init() {
		if (this.initialized) return;
		console.log('[Cookie Cloud] Initializing.');

		this.initialized = true;
		this.installHooks();
		this.installMenu();

		if (this.username) {
			this.ui.status = 'Checking session for ' + this.username + '...';
			if (Game.ready && !this.startupChecked) {
				setTimeout(() => this.startupSync(), 1500);
			}
		} else {
			this.ui.status = 'Not logged in.';
		}

		console.log('[Cookie Cloud] Initialized.');
	}
};

window.CookieCloud = CookieCloud;

// Register Steam mod
Game.registerMod('KingNullboy Cookie Cloud', {
	init: function () {
		CookieCloud.init();
	},
	save: function () {
		return '';
	},
	load: function (str) {}
});