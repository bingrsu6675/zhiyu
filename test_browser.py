"""Run a private test server, with no network model and no production writes."""
import os,subprocess,tempfile,threading,time
from pathlib import Path
import uvicorn

if __name__=='__main__':
    with tempfile.TemporaryDirectory() as folder:
        os.environ.update(ZHIYU_DB=str(Path(folder)/'browser.sqlite'),ZHIYU_DATABASE_URL='',DEEPSEEK_API_KEY='')
        server=uvicorn.Server(uvicorn.Config('app:app',host='127.0.0.1',port=18877,log_level='warning'))
        task=threading.Thread(target=server.run,daemon=True)
        task.start()
        for _ in range(80):
            if server.started:break
            time.sleep(.1)
        if not server.started:raise RuntimeError('测试服务无法启动')
        try:subprocess.run(['node','test_browser.cjs'],check=True,cwd=Path(__file__).parent)
        finally:
            server.should_exit=True
            task.join(5)
