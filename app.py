import base64
import hashlib
import os
import re
import secrets
import time
from datetime import timedelta
from urllib.parse import urlencode, urlparse

import requests
from dotenv import load_dotenv
from flask import Flask, abort, redirect, render_template, request, session, url_for

load_dotenv()


def create_app(config=None):
    app = Flask(__name__)
    app.config.update(
        SECRET_KEY=os.getenv('SECRET_KEY'),
        YANDEX_CLIENT_ID=os.getenv('YANDEX_CLIENT_ID', ''),
        YANDEX_CLIENT_SECRET=os.getenv('YANDEX_CLIENT_SECRET', ''),
        YANDEX_REDIRECT_URI=os.getenv('YANDEX_REDIRECT_URI', 'http://localhost:5000/auth/yandex/callback'),
        SESSION_COOKIE_HTTPONLY=True,
        SESSION_COOKIE_SAMESITE='Lax',
        SESSION_COOKIE_SECURE=os.getenv('COOKIE_SECURE', 'false').lower() == 'true',
        PERMANENT_SESSION_LIFETIME=timedelta(hours=2),
    )
    if config:
        app.config.update(config)
    if not app.config['SECRET_KEY'] or len(app.config['SECRET_KEY']) < 32:
        raise RuntimeError('Set SECRET_KEY to a random string of at least 32 characters (see README.md).')
    uri = urlparse(app.config['YANDEX_REDIRECT_URI'])
    if uri.scheme != 'https' and not (uri.scheme == 'http' and uri.hostname in ('localhost', '127.0.0.1')):
        raise RuntimeError('Redirect URI must use HTTPS, except localhost.')
    if uri.scheme == 'https':
        app.config['SESSION_COOKIE_SECURE'] = True

    def allow_local_setup():
        return (not app.config['YANDEX_CLIENT_ID'] and uri.hostname in ('localhost', '127.0.0.1')
                and request.remote_addr in ('127.0.0.1', '::1'))

    def login_page(message=None, status=200):
        if allow_local_setup() and 'setup_csrf' not in session:
            session['setup_csrf'] = secrets.token_urlsafe(32)
        return render_template('login.html', error=message, configured=bool(app.config['YANDEX_CLIENT_ID']),
                               local_setup=allow_local_setup(), redirect_uri=app.config['YANDEX_REDIRECT_URI'],
                               setup_csrf=session.get('setup_csrf', '')), status

    def login_error(message, status=400):
        return login_page(message, status)

    @app.after_request
    def headers(response):
        response.headers['X-Content-Type-Options'] = 'nosniff'
        response.headers['Referrer-Policy'] = 'no-referrer'
        response.headers['X-Frame-Options'] = 'DENY'
        response.headers['Content-Security-Policy'] = "default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; form-action 'self' https://oauth.yandex.ru https://passport.yandex.ru https://id.yandex.ru; base-uri 'self'"
        if request.endpoint != 'static':
            response.headers['Cache-Control'] = 'no-store'
        return response

    @app.get('/')
    def home():
        return render_template('index.html')

    @app.get('/login')
    def login():
        if session.get('user'):
            return redirect(url_for('eye'))
        return login_page()

    @app.route('/auth/yandex', methods=['GET', 'POST'])
    def authorize():
        client_id = app.config['YANDEX_CLIENT_ID']
        if request.method == 'POST':
            nonce = session.pop('setup_csrf', '')
            if not allow_local_setup() or not nonce or not secrets.compare_digest(
                    request.form.get('setup_csrf', '').encode(), nonce.encode()):
                return login_error('Откройте страницу входа заново и повторите попытку.')
            client_id = request.form.get('client_id', '').strip()
            if not re.fullmatch(r'[A-Za-z0-9_-]{8,128}', client_id):
                return login_error('Проверьте публичный ClientID приложения Яндекс ID.')
        if not client_id:
            return login_error('Вход пока не настроен. Владельцу сайта нужно подключить приложение Яндекс ID.', 503)
        state = secrets.token_urlsafe(32)
        verifier = secrets.token_urlsafe(48)
        session['oauth'] = {'state': state, 'verifier': verifier, 'created': time.time(), 'client_id': client_id}
        challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b'=').decode()
        return redirect('https://oauth.yandex.ru/authorize?' + urlencode({
            'response_type': 'code', 'client_id': client_id,
            'redirect_uri': app.config['YANDEX_REDIRECT_URI'], 'scope': 'login:info',
            'state': state, 'code_challenge': challenge, 'code_challenge_method': 'S256',
        }), code=303 if request.method == 'POST' else 302)

    @app.get('/auth/yandex/callback')
    def callback():
        pending = session.pop('oauth', None)
        state = request.args.get('state', '')
        if (not pending or not pending.get('client_id') or not state or
                not secrets.compare_digest(pending['state'].encode(), state.encode()) or
                time.time() - pending['created'] > 600 or
                (app.config['YANDEX_CLIENT_ID'] and pending['client_id'] != app.config['YANDEX_CLIENT_ID'])):
            return login_error('Сеанс входа истёк или не прошёл проверку. Попробуйте войти снова.')
        if request.args.get('error'):
            return login_error('Вход отменён или отклонён Яндексом. Можно попробовать ещё раз.')
        code = request.args.get('code')
        if not code:
            return login_error('Яндекс не вернул код подтверждения. Повторите вход.')
        try:
            data = {'grant_type': 'authorization_code', 'code': code, 'code_verifier': pending['verifier']}
            auth = None
            if app.config['YANDEX_CLIENT_ID'] and app.config['YANDEX_CLIENT_SECRET']:
                auth = (app.config['YANDEX_CLIENT_ID'], app.config['YANDEX_CLIENT_SECRET'])
            else:
                # A public Yandex client can exchange the code with S256 PKCE.
                data['client_id'] = pending['client_id']
            response = requests.post('https://oauth.yandex.ru/token', data=data, auth=auth, timeout=10,
                                     allow_redirects=False)
            response.raise_for_status()
            token = response.json().get('access_token')
            if not isinstance(token, str) or not token:
                raise ValueError('Missing token')
            response = requests.get('https://login.yandex.ru/info', params={'format': 'json'},
                                    headers={'Authorization': 'OAuth ' + token}, timeout=10, allow_redirects=False)
            response.raise_for_status()
            profile = response.json()
            if (not isinstance(profile.get('id'), (str, int)) or not profile['id'] or
                    profile.get('client_id', pending['client_id']) != pending['client_id']):
                raise ValueError('Missing user ID')
        except (requests.RequestException, ValueError, TypeError, AttributeError):
            # Never log OAuth response bodies, codes, tokens or secrets.
            return login_error('Не удалось завершить вход. Попробуйте ещё раз немного позже.', 502)
        session.clear()
        session.permanent = True
        session['user'] = {'id': str(profile['id']), 'name': str(profile.get('display_name') or profile.get('login') or 'Гость')[:120]}
        session['csrf'] = secrets.token_urlsafe(32)
        return redirect(url_for('eye', arrival='1'))

    @app.get('/eye')
    def eye():
        if not session.get('user'):
            return redirect(url_for('login'))
        return render_template('eye.html', user=session['user'], csrf=session['csrf'])

    @app.post('/logout')
    def logout():
        csrf = session.get('csrf', '')
        if not csrf or not secrets.compare_digest(csrf.encode(), request.form.get('csrf', '').encode()):
            abort(400)
        session.clear()
        return redirect(url_for('home'))

    return app


if __name__ == '__main__':
    create_app().run(host='127.0.0.1', port=5000, debug=False)
