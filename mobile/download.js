// 网页导出的备份、图片和日历均通过临时 blob 链接下载。
(() => {
    const android = window.HrtDownloads;
    const ios = window.webkit?.messageHandlers?.saveFile;
    if (!android && !ios) return;
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
        if (!this.download || this.protocol !== 'blob:') return click.call(this);
        const name = this.download;
        // 网页会在 click 返回后释放 URL，此处立即开始读取。
        fetch(this.href).then(response => response.blob()).then(blob => {
            const reader = new FileReader();
            reader.onload = () => {
                const data = reader.result.split(',')[1];
                if (android) android.save(name, data, this.dataset.share || '', this.dataset.save || '');
                else ios.postMessage({ name, data });
            };
            reader.readAsDataURL(blob);
        });
    };
})();
